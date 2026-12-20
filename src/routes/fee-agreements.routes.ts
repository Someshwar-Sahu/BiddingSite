import { Router, type Request, type Response, type NextFunction } from 'express';
import type Database from 'better-sqlite3';
import type { Server } from 'socket.io';
import { requireAdminAuth, requireCustomerAuth } from '../auth.js';
import { evaluateCompanyFees, FeeError, changeFee, feeCycleMs, feeProtectionMs, readFeeAccount } from '../billing/fees.js';
import { hasCompanyFee } from '../billing/company-fee-access.js';
import { publishNotification } from '../notifications.js';
import { effectiveBillingContacts } from '../billing/billing-contacts.js';
import { confirmationDate, renderConfirmation } from '../billing/confirmation-pdf.js';
import { formatPaise } from '../billing/money.js';

export function requireCompanyFee(db: Database.Database, page = false) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (hasCompanyFee(db,(req as any).customerOrgId)) return next();
    if (page) return res.redirect('/customer/billing');
    return res.status(403).json({code:'COMPANY_FEE_REQUIRED',error:'An authorized billing contact must complete the company fee agreement.'});
  };
}

export function createFeeRouter(db: Database.Database, io: Server) {
  const router = Router();
  const handle = (fn: (req: Request, res: Response)=>unknown) => async (req:Request,res:Response,next:NextFunction) => {
    res.set('Cache-Control','no-store');
    try { await fn(req,res); }
    catch (error) {
      if (error instanceof FeeError) res.status(error.status).json({error:error.message});
      else next(error);
    }
  };
  const page = (input: unknown) => {
    const value = Number(input ?? 0);
    if (!Number.isInteger(value) || value<0 || value>1_000_000) throw new FeeError('Invalid page.',400);
    return value;
  };
  router.get('/admin/billing/fees',requireAdminAuth(db),handle((req,res)=>{
    const q = typeof req.query.q==='string' ? req.query.q.trim().slice(0,120) : '';
    const filter = typeof req.query.status==='string' ? req.query.status : '';
    const now = Date.now();
    const directory = `WITH latest AS (
      SELECT o.id,o.name,o.email,c.started_at,a.fee_paise,p.party,p.fee_paise AS offered_fee,p.deadline,
        EXISTS(SELECT 1 FROM billing_fee_offers r WHERE r.organization_id=o.id AND r.cycle_started_at=c.started_at) AS proposed,
        EXISTS(SELECT 1 FROM billing_fee_events e WHERE e.organization_id=o.id AND e.action='suspend'
          AND e.recorded_at>c.started_at AND e.agreement_revision=c.agreement_revision) AS suspended
      FROM organizations o LEFT JOIN billing_fee_cycles c ON c.organization_id=o.id AND c.started_at=(
        SELECT max(x.started_at) FROM billing_fee_cycles x WHERE x.organization_id=o.id)
      LEFT JOIN billing_fee_agreements a ON a.organization_id=o.id AND a.revision=c.agreement_revision
      LEFT JOIN billing_fee_offers p ON p.organization_id=o.id AND p.status='pending' AND p.deadline>@now
      WHERE @q='' OR instr(lower(o.name),lower(@q))>0 OR instr(lower(o.email),lower(@q))>0 OR instr(lower(o.id),lower(@q))>0
    ), states AS (
      SELECT *, CASE WHEN started_at IS NULL THEN 'initial' WHEN suspended THEN 'suspended'
        WHEN (CASE WHEN proposed THEN @now-started_at ELSE (@now-started_at)%@cycle END)<@protection THEN 'protected'
        WHEN @now-started_at<@cycle OR NOT proposed THEN 'revision_window'
        WHEN party IS NOT NULL THEN 'awaiting_response' ELSE 'resolution_required' END AS phase FROM latest
    )`;
    const bindings={now,q,protection:feeProtectionMs,cycle:feeCycleMs};
    const companies = db.prepare(directory+`
      SELECT * FROM states WHERE @filter='' OR @filter=phase OR (@filter='active' AND fee_paise IS NOT NULL AND phase<>'suspended')
        OR (@filter='customer_response' AND party='admin') OR (@filter='admin_response' AND party='customer')
      ORDER BY name COLLATE NOCASE,id LIMIT 21 OFFSET @offset`).all({
      ...bindings,filter,offset:page(req.query.page)*20,
    }) as {id:string;phase:string;party:string|null}[];
    const summary = db.prepare(directory+` SELECT
      count(*) FILTER(WHERE phase='initial') AS initial,
      count(*) FILTER(WHERE fee_paise IS NOT NULL AND phase<>'suspended') AS active,
      count(*) FILTER(WHERE party='admin') AS customer_response,
      count(*) FILTER(WHERE party='customer') AS admin_response,
      count(*) FILTER(WHERE phase='resolution_required') AS resolution_required,
      count(*) FILTER(WHERE phase='suspended') AS suspended
      FROM states`).get(bindings);
    res.json({summary,companies:companies.slice(0,20).map(row=>({...row,
      contactReady:row.phase!=='initial' || effectiveBillingContacts(db,row.id).length>0})),more:companies.length>20});
  }));
  for (const party of ['admin','customer'] as const) {
    const path = party==='admin' ? '/admin/billing/fees/:org' : '/customer/billing';
    const auth = party==='admin' ? requireAdminAuth(db) : requireCustomerAuth(db);
    const scope = (req: Request) => ({
      org: party==='admin' ? String(req.params.org) : (req as any).customerOrgId as string,
      actor: {party,userId:(party==='admin'?(req as any).adminUser:(req as any).customerUser).userId as string},
    });
    router.get(path+'/agreements/:revision/terms',auth,handle((req,res)=>{
      const {org}=scope(req);
      const revision=String(req.params.revision);
      if (!/^[1-9]\d{0,8}$/.test(revision)) return res.sendStatus(404);
      const terms=db.prepare(`SELECT t.content FROM billing_fee_agreements a
        JOIN billing_fee_terms t ON t.version=a.terms_version
        WHERE a.organization_id=? AND a.revision=?`).pluck().get(org,Number(revision));
      if (typeof terms!=='string') return res.sendStatus(404);
      return res.attachment('company-fee-agreement-'+revision+'-terms.txt').type('text/plain').send(terms);
    }));
    router.get(path+'/agreements/:revision/confirmation.pdf',auth,handle(async(req,res)=>{
      const {org}=scope(req);
      const revision=String(req.params.revision);
      if (!/^[1-9]\d{0,8}$/.test(revision)) return res.sendStatus(404);
      const record=db.prepare(`SELECT a.fee_paise,a.accepted_by,a.accepted_at,a.effective_at,a.terms_version,t.content,
          s.company_name,p.document AS issuer,l.png AS logo
        FROM billing_fee_agreements a JOIN billing_fee_terms t ON t.version=a.terms_version
        LEFT JOIN billing_fee_confirmation_snapshots s ON s.organization_id=a.organization_id AND s.agreement_revision=a.revision
        LEFT JOIN billing_setting_versions p ON p.revision=s.issuer_revision AND p.kind='business'
        LEFT JOIN billing_logo_assets l ON l.digest=p.logo_digest
        WHERE a.organization_id=? AND a.revision=?`).get(org,Number(revision)) as
        {fee_paise:number;accepted_by:string;accepted_at:string;effective_at:string;terms_version:string;content:string;
          company_name:string|null;issuer:string|null;logo:Buffer|null}|undefined;
      if (!record) return res.sendStatus(404);
      const identity=org.replace(/[^a-zA-Z0-9_-]/g,'_');
      const reference='NTA-FA-'+identity+'-'+revision;
      const issuer=record.issuer?JSON.parse(record.issuer).legalName as string:undefined;
      const pdf=await renderConfirmation({title:'Company Fee Agreement History',reference,issuer,logo:record.logo??undefined,
        fields:[['Company',record.company_name?record.company_name+' ('+org+')':org],['Agreement version',revision],
          ['Agreed service fee per auction','INR '+formatPaise(record.fee_paise).slice(1)],['Accepted by account',record.accepted_by],
          ['Accepted',confirmationDate(record.accepted_at)],['Effective',confirmationDate(record.effective_at)],
          ['Terms version',record.terms_version]],
        notes:[...(!record.issuer?['The original issuer profile was not recorded with this agreement.']:[]),
          'This historical agreement establishes the company rate. It is not a payment request or a tax invoice.',
          ...record.content.split(/\n\s*\n/)]});
      return res.type('application/pdf').attachment(reference+'.pdf').send(pdf);
    }));
    router.get(path,auth,handle((req,res)=>{
      const {org,actor} = scope(req);
      const search = typeof req.query.historySearch==='string' ? req.query.historySearch.trim().slice(0,120) : '';
      const {data,notices} = readFeeAccount(db,org,actor,page(req.query.page),search);
      for (const notice of notices) publishNotification(io,notice);
      res.json(data);
    }));
    router.post(path,auth,handle((req,res)=>{
      const {org,actor} = scope(req);
      const {result,notices} = changeFee(db,org,actor,req.body??{});
      for (const notice of notices) publishNotification(io,notice);
      res.json({eventId:result});
    }));
  }
  return router;
}

export function startFeeLifecycle(db: Database.Database, io: Server) {
  let cursor = '';
  const run = () => {
    try {
      const ids = db.prepare(`SELECT organization_id FROM (
        SELECT organization_id FROM billing_fee_cycles UNION SELECT organization_id FROM billing_fee_offers WHERE status='pending'
      ) WHERE organization_id>? ORDER BY organization_id LIMIT 100`).pluck().all(cursor) as string[];
      for (const org of ids) {
        const {notices} = evaluateCompanyFees(db,org);
        for (const notice of notices) publishNotification(io,notice);
        cursor = org;
      }
      if (ids.length<100) cursor = '';
    } catch (error) { console.error('Fee lifecycle evaluation failed.',error); }
  };
  const timer = setInterval(run,60_000);
  timer.unref();
  return ()=>clearInterval(timer);
}
