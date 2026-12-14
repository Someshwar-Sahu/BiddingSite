import {Router,type NextFunction,type Request,type Response} from 'express';
import type Database from 'better-sqlite3';
import {requireAdminAuth,requireCustomerAuth,type UserSession} from '../auth.js';
import {listBillingCompanies,readBillingOverview} from '../billing/overview.js';
import {PaymentError,paymentCompany} from '../billing/payments.js';
import {requireCompanyFee} from './fee-agreements.routes.js';
import {accountingColumns,accountingRupees,renderAccountingWorkbook,type AccountingRow} from '../billing/accounting-xlsx.js';

function query(req:Request,key:string) {
  const value=req.query[key];
  if (value===undefined) return '';
  if (typeof value!=='string'||value.length>200) throw new PaymentError('Invalid filter.',400);
  return value.trim();
}

function dateFilter(value:string) {
  if (!value) return null;
  const date=new Date(value+'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)
    throw new PaymentError('Enter a valid date.',400);
  return value;
}

const csvCell=(value:string)=>{
  const safe=/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
};
function* accountingRows(db:Database.Database,filters:{company:string|null;kind:string;from:string|null;to:string|null}):Generator<AccountingRow> {
  const rows=db.prepare(`WITH entries AS (
      SELECT l.id,l.organization_id,l.obligation_id,l.quote_revision,l.kind,l.amount_paise,l.recorded_at,
        CASE WHEN EXISTS(SELECT 1 FROM billing_ledger_entries r WHERE r.reverses_id=l.id) THEN 'reversed' ELSE 'recorded' END AS status
      FROM billing_ledger_entries l WHERE (@company IS NULL OR l.organization_id=@company)
      UNION ALL SELECT id,organization_id,obligation_id,quote_revision,'unallocated_credit',amount_paise,
        datetime(recorded_at/1000,'unixepoch'),'verified_unallocated'
      FROM billing_unallocated_credits WHERE (@company IS NULL OR organization_id=@company)
    ) SELECT e.*,o.name,q.reference,date(e.recorded_at,'+5 hours','+30 minutes') AS ist_date
      FROM entries e JOIN organizations o ON o.id=e.organization_id JOIN billing_quotation_references q ON q.obligation_id=e.obligation_id
      WHERE (@kind='' OR e.kind=@kind) AND (@from IS NULL OR ist_date>=@from) AND (@to IS NULL OR ist_date<=@to)
      ORDER BY julianday(e.recorded_at) DESC,e.id`).iterate(filters) as Iterable<{
        organization_id:string;name:string;reference:string;quote_revision:number;kind:string;amount_paise:number;status:string;ist_date:string;
      }>;
  for (const row of rows) {
    yield [row.organization_id,row.name,row.reference,row.quote_revision,row.ist_date,row.kind,row.status,row.amount_paise];
  }
}

export function createBillingOverviewRouter(db:Database.Database) {
  const router=Router();
  const admin=requireAdminAuth(db),customer=requireCustomerAuth(db);
  const handle=(work:(req:Request,res:Response)=>unknown)=>async(req:Request,res:Response,next:NextFunction)=>{
    res.set('Cache-Control','no-store');
    try {await work(req,res);}
    catch(error) {
      if (error instanceof PaymentError&&!res.headersSent) res.status(error.status).json({error:error.message});
      else next(error);
    }
  };
  router.get('/admin/billing/overview',admin,handle((req,res)=>res.json(readBillingOverview(db,
    {party:'admin',userId:(req as Request&{adminUser:UserSession}).adminUser.userId},query(req,'company')||undefined))));
  router.get('/customer/billing/overview',customer,requireCompanyFee(db),handle((req,res)=>{
    const session=(req as Request&{customerUser:UserSession;customerOrgId?:string});
    if (!session.customerOrgId) throw new PaymentError('Company unavailable.',403);
    res.json(readBillingOverview(db,{party:'customer',userId:session.customerUser.userId,org:session.customerOrgId}));
  }));
  router.get('/admin/billing/companies',admin,handle((req,res)=>{
    const pageInput=query(req,'page')||'0',page=Number(pageInput);
    const filter=query(req,'status'),attention=query(req,'attention');
    if (!/^\d+$/.test(pageInput)||page>10000||!['','initial','active','suspended'].includes(filter)||
      !['','reconciliation'].includes(attention)) throw new PaymentError('Invalid company filter.',400);
    res.json(listBillingCompanies(db,query(req,'q'),filter,page,attention));
  }));
  router.get(['/admin/billing/accounting.csv','/admin/billing/accounting.xlsx'],admin,handle((req,res)=>{
    const company=query(req,'company')||null,kind=query(req,'kind');
    const from=dateFilter(query(req,'from')),to=dateFilter(query(req,'to'));
    if (from&&to&&from>to) throw new PaymentError('The end date must be on or after the start date.',400);
    if (!['','cash_received','tds_verified','refund_paid','excess_returned','reversal','unallocated_credit'].includes(kind))
      throw new PaymentError('Invalid accounting entry type.',400);
    if (company) paymentCompany(db,company);
    const rows=accountingRows(db,{company,kind,from,to});
    if (req.path.endsWith('.xlsx')) {
      let workbook;
      try {workbook=renderAccountingWorkbook(rows);}
      catch(error) {if(error instanceof RangeError) throw new PaymentError(error.message,400);throw error;}
      res.attachment('nextrade-accounting.xlsx').type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(workbook);
      return;
    }
    const lines=[accountingColumns.join(',')];
    for (const [id,name,quote,revision,date,entry,status,paise] of rows)
      lines.push([id,name,quote,String(revision),date,entry,status,accountingRupees(paise)].map(csvCell).join(','));
    res.type('text/csv; charset=utf-8').attachment('nextrade-accounting.csv').send(lines.join('\r\n')+'\r\n');
  }));
  return router;
}
