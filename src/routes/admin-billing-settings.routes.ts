import {Router,json,type Request,type Response} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {validateSession,type UserSession} from '../auth.js';
import {persistNotification,publishNotification} from '../notifications.js';
import {responsibilityCandidates} from '../responsibility.js';
import {validateBillingLogo} from '../billing/logo.js';
import {effectiveBillingContacts,updateBillingContacts} from '../billing/billing-contacts.js';
import {managePin,performProtectedAction,pinStatus} from '../billing/security-pin.js';
import {BillingSettingsError,settingVersion,settingView,writeSetting} from '../billing/settings-history.js';
import {auditFilters,listSettingsAudit,maskBank,settingsAuditDetails} from '../billing/settings-audit.js';
import {bankValues,businessValues,companyProfileValues,policyValues,safeVersion,settingsObject,settingText} from '../billing/settings-values.js';
import {notifyBankChange} from '../billing/finance-links.js';
import {legalContactDraft,saveLegalContactDraft} from '../legal-contact-drafts.js';

const companyPolicyQuery=`SELECT unpaid_auction_limit AS unpaidAuctionLimit,pay_later_days AS payLaterDays,
  cancellation_cutoff_minutes AS cancellationCutoffMinutes,verification_grace_minutes AS verificationGraceMinutes FROM billing_company_policies WHERE organization_id=?`;
const fallbackPolicy={unpaidAuctionLimit:null,payLaterDays:null,cancellationCutoffMinutes:null,verificationGraceMinutes:null};

function globalPolicy(db:Database.Database) {
  const row=db.prepare(`SELECT proposed_fee_paise AS proposedFeePaise,unpaid_auction_limit AS unpaidAuctionLimit,
    pay_later_days AS payLaterDays,cancellation_cutoff_minutes AS cancellationCutoffMinutes,
    verification_grace_minutes AS verificationGraceMinutes,quotation_validity_days AS quotationValidityDays,
    reminder_days_json AS reminderDays FROM billing_policy_defaults WHERE singleton=1`).get() as Record<string,unknown>;
  return {...row,reminderDays:JSON.parse(String(row.reminderDays))};
}

export function createAdminBillingSettingsRouter(db:Database.Database,io:Server) {
  const router=Router();
  const parseBusiness=json({limit:7*1024*1024,inflate:false});
  let activeBusinessUploads=0;
  const actor=(req:Request)=>(req as Request & {adminUser:UserSession}).adminUser.userId;
  const org=(req:Request)=>{
    const id=String(req.params.orgId);
    if (!db.prepare('SELECT 1 FROM organizations WHERE id=?').get(id)) throw new BillingSettingsError('Company not found.',404);
    return id;
  };
  function handle(handler:(req:Request,res:Response)=>unknown|Promise<unknown>) {
    return async (req:Request,res:Response)=>{
      try { await handler(req,res); }
      catch (error) {
        if (error instanceof BillingSettingsError) {
          if (error.lockedUntil) res.setHeader('Retry-After',String(Math.max(1,Math.ceil((error.lockedUntil-Date.now())/1000))));
          res.status(error.status).json({error:error.message,code:error.code,lockedUntil:error.lockedUntil});
        } else {
          console.error('Admin billing settings request failed.');
          res.status(500).json({error:'Unable to complete the billing settings request.'});
        }
      }
    };
  }

  router.get('/',handle((req,res)=>{
    const bank=settingView(settingVersion(db,'bank'));
    res.json({
      business:settingView(settingVersion(db,'business')),
      bank:{...bank,values:maskBank(bank.values)},
      policy:{...settingView(settingVersion(db,'policy')),values:globalPolicy(db)},
      pin:pinStatus(db,actor(req)),
    });
  }));

  router.put('/business',(req,res,next)=>{
    if (activeBusinessUploads>=2) {
      res.status(429).json({error:'Logo processing is busy. Try again shortly.'});
      return;
    }
    activeBusinessUploads++;
    let processing=false;
    res.once('close',()=>{if (!processing) activeBusinessUploads--;});
    parseBusiness(req,res,error=>{
      if (error) { next(error);return; }
      if (res.destroyed) return;
      processing=true;
      next();
    });
  },handle(async (req,res)=>{
    try {
      const body=settingsObject(req.body);
      const expected=safeVersion(body.expectedRevision);
      const values=businessValues(settingsObject(body.values));
      const logo=body.logo===undefined || body.logo===null ? null : await validateBillingLogo(body.logo);
      if (res.destroyed) return;
      const result=db.transaction(()=>{
        const session=(req as Request & {adminUser:UserSession}).adminUser;
        if (!validateSession(db,session.sessionId,'admin')) throw new BillingSettingsError('Admin authentication required.',401);
        const previous=settingVersion(db,'business');
        const digest=body.logo===undefined ? previous?.logo_digest??null : logo?.digest??null;
        if (logo) db.prepare('INSERT OR IGNORE INTO billing_logo_assets VALUES (?,?)').run(logo.digest,logo.png);
        return writeSetting(db,'business',null,session.userId,expected,values,'Business profile saved.',digest);
      }).immediate();
      res.json(result);
    } finally { activeBusinessUploads--; }
  }));

  router.get('/logo/:digest',handle((req,res)=>{
    const digest=String(req.params.digest);
    const content=/^[a-f0-9]{64}$/.test(digest) && db.prepare('SELECT png FROM billing_logo_assets WHERE digest=?').pluck().get(digest);
    if (!Buffer.isBuffer(content)) throw new BillingSettingsError('Logo not found.',404);
    res.type('image/png').send(content);
  }));

  router.get('/pin',handle((req,res)=>{res.json(pinStatus(db,actor(req)));}));
  router.get('/legal-contact',handle((_req,res)=>{res.json(legalContactDraft(db));}));
  router.put('/legal-contact',handle((req,res)=>{res.json(saveLegalContactDraft(db,actor(req),req.body));}));
  router.put('/pin',handle((req,res)=>{res.json(managePin(db,actor(req),settingsObject(req.body)));}));

  router.put('/bank',handle((req,res)=>{
    const body=settingsObject(req.body);
    const expected=safeVersion(body.expectedRevision);
    const values=bankValues(settingsObject(body.values));
    const reason=settingText(body.reason,'a bank change reason',500);
    const admin=actor(req);
    const {result,notices}=performProtectedAction(db,admin,'bank','receiving-bank',body.operationId,body.pin,()=>{
      const result=writeSetting(db,'bank',null,admin,expected,values,reason);
      return {result,notices:result.revision===expected?[]:notifyBankChange(db,admin,result.revision)};
    });
    notices.forEach(notice=>publishNotification(io,notice));
    res.json({...result,values:maskBank(result.values)});
  }));

  router.put('/policy',handle((req,res)=>{
    const body=settingsObject(req.body);
    const policy=policyValues(settingsObject(body.values));
    if (!('proposedFeePaise' in policy)) throw new Error('Global billing policy was not normalized.');
    const result=db.transaction(()=>{
      const version=writeSetting(db,'policy',null,actor(req),safeVersion(body.expectedRevision),policy,'Global billing defaults saved.');
      db.prepare(`UPDATE billing_policy_defaults SET proposed_fee_paise=?,unpaid_auction_limit=?,pay_later_days=?,cancellation_cutoff_minutes=?,
        verification_grace_minutes=?,quotation_validity_days=?,reminder_days_json=? WHERE singleton=1`).run(
        policy.proposedFeePaise,policy.unpaidAuctionLimit,policy.payLaterDays,policy.cancellationCutoffMinutes,
        policy.verificationGraceMinutes,policy.quotationValidityDays,JSON.stringify(policy.reminderDays));
      return version;
    }).immediate();
    res.json(result);
  }));

  router.get('/companies/:orgId',handle((req,res)=>{
    const id=org(req);
    res.json({
      profile:settingView(settingVersion(db,'company-profile',id)),
      companyDetails:db.prepare(`SELECT name AS legalName,COALESCE(gstin,'') AS gstin,email,COALESCE(phone,'') AS phone
        FROM organizations WHERE id=?`).get(id),
      policy:{...settingView(settingVersion(db,'company-policy',id)),values:db.prepare(companyPolicyQuery).get(id)??fallbackPolicy},
      contacts:settingView(settingVersion(db,'contacts',id)),
      effectiveContacts:effectiveBillingContacts(db,id),
      candidates:responsibilityCandidates(db,id),
      defaults:globalPolicy(db),
    });
  }));

  router.put('/companies/:orgId/profile',handle((req,res)=>{
    const id=org(req),body=settingsObject(req.body);
    const values=companyProfileValues(settingsObject(body.values));
    res.json(db.transaction(()=>writeSetting(db,'company-profile',id,actor(req),safeVersion(body.expectedRevision),
      values,'Separate customer billing profile saved.')).immediate());
  }));

  router.put('/companies/:orgId/policy',handle((req,res)=>{
    const id=org(req),body=settingsObject(req.body);
    const policy=policyValues(settingsObject(body.values),true);
    const {current,notice}=db.transaction(()=>{
      const previous=settingVersion(db,'company-policy',id)?.revision??0;
      const current=writeSetting(db,'company-policy',id,actor(req),safeVersion(body.expectedRevision),policy,'Company billing policy overrides saved.');
      db.prepare(`INSERT INTO billing_company_policies(organization_id,unpaid_auction_limit,pay_later_days,cancellation_cutoff_minutes,verification_grace_minutes)
        VALUES (?,?,?,?,?) ON CONFLICT(organization_id) DO UPDATE SET unpaid_auction_limit=excluded.unpaid_auction_limit,
        pay_later_days=excluded.pay_later_days,cancellation_cutoff_minutes=excluded.cancellation_cutoff_minutes,
        verification_grace_minutes=excluded.verification_grace_minutes`).run(id,policy.unpaidAuctionLimit,policy.payLaterDays,
        policy.cancellationCutoffMinutes,policy.verificationGraceMinutes);
      const notice=current.revision===previous ? null : persistNotification(db,{recipient_role:'customer',recipient_org_id:id,
        emailRecipients:true,type:'billing_policy_changed',title:'Company billing settings updated',
        message:'NexTrade Operations updated your company’s billing policy defaults. Existing accepted commitments retain their terms.',
        target_url:'/customer/billing/pay-later'});
      return {current,notice};
    }).immediate();
    publishNotification(io,notice);
    res.json(current);
  }));

  router.put('/companies/:orgId/contacts',handle((req,res)=>{
    const id=org(req),body=settingsObject(req.body);
    if (body.companyVerified!==true) throw new BillingSettingsError('Confirm that you verified billing authority with the company.');
    const reason=settingText(body.reason,'a verification note',500);
    const expected=safeVersion(body.expectedRevision);
    const result=performProtectedAction(db,actor(req),'contacts',id,body.operationId,body.pin,
      ()=>updateBillingContacts(db,id,actor(req),expected,body.employeeIds,reason));
    for (const notice of result.notices) publishNotification(io,notice);
    res.json(result.current);
  }));

  router.get('/history/filters',handle((_req,res)=>{res.json(auditFilters(db));}));
  router.get('/history',handle((req,res)=>{res.json(listSettingsAudit(db,req.query));}));
  router.get('/history/:id',handle((req,res)=>{
    const id=Number(req.params.id);
    if (!Number.isSafeInteger(id) || id<1) throw new BillingSettingsError('Audit event not found.',404);
    res.json(settingsAuditDetails(db,id));
  }));
  return router;
}
