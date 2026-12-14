import {Router,type NextFunction,type Request,type Response} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {requireAdminAuth,requireCustomerAuth,type UserSession} from '../auth.js';
import {financeCapability,manageFinanceLink} from '../billing/finance-links.js';
import {companyPaymentHistory,companyPaymentSummary,companyTokenSummary,decidePayment,entitlementFunding,listEntitlements,listEntitlementUnits,listPayments,
  listPendingPurchases,paymentClaimDirectory,paymentCompanies,PaymentError,paymentDocument,readPayment,recordUnallocatedCredit,reportPaymentClaim,reversePayment,submitPayment,tokenCompanies,
  type PaymentActor} from '../billing/payments.js';
import {renderPaymentDocument} from '../billing/payment-pdf.js';
import {readQuotationDocument} from '../billing/quotations.js';
import {BillingSettingsError} from '../billing/settings-history.js';
import {publishNotification} from '../notifications.js';

function body(req:Request):Record<string,unknown> {
  if (!req.body||typeof req.body!=='object'||Array.isArray(req.body)) throw new PaymentError('Provide payment details as JSON.',400);
  return req.body as Record<string,unknown>;
}

function integer(raw:unknown,min:number,max:number) {
  const value=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):NaN;
  if (!Number.isSafeInteger(value)||value<min||value>max) throw new PaymentError('Invalid payment lookup.',400);
  return value;
}

export function createPaymentRouter(db:Database.Database,io:Server) {
  const router=Router();
  const handle=(work:(req:Request,res:Response)=>unknown)=>async(req:Request,res:Response,next:NextFunction)=>{
    res.set('Cache-Control','no-store');
    try {await work(req,res);}
    catch(error) {
      if (error instanceof PaymentError||error instanceof BillingSettingsError) res.status(error.status).json({error:error.message});
      else next(error);
    }
  };
  const publish=(notices:Parameters<typeof publishNotification>[1][])=>notices.forEach(notice=>publishNotification(io,notice));
  const search=(req:Request)=>typeof req.query.q==='string'?req.query.q.trim().slice(0,120):'';
  const page=(req:Request)=>integer(req.query.page??'0',0,10_000);
  for (const party of ['admin','customer'] as const) {
    const root='/'+party+'/billing/payments';
    const auth=party==='admin'?requireAdminAuth(db):requireCustomerAuth(db);
    function actor(req:Request):PaymentActor {
      const route=req as Request&{adminUser:UserSession;customerUser:UserSession;customerOrgId?:string};
      if (party==='admin') return {party,userId:route.adminUser.userId};
      if (!route.customerOrgId) throw new PaymentError('Company unavailable.',403);
      return {party,userId:route.customerUser.userId,org:route.customerOrgId};
    }
    const id=(req:Request)=>String(req.params.id);
    const revision=(req:Request)=>integer(req.params.revision,1,Number.MAX_SAFE_INTEGER);
    const company=(req:Request)=>String(req.params.companyId);
    const tokenRoot='/'+party+'/billing/tokens';
    router.get(root,auth,handle((req,res)=>res.json(listPayments(db,actor(req),search(req),page(req),
      typeof req.query.status==='string'?req.query.status:''))));
    router.get(tokenRoot,auth,handle((req,res)=>res.json(listEntitlements(db,actor(req),
      typeof req.query.company==='string'?req.query.company:null,search(req),page(req)))));
    if (party==='customer') router.get(tokenRoot+'/pending',auth,handle((req,res)=>res.json(
      listPendingPurchases(db,actor(req),'',search(req),page(req)))));
    router.get(root+'/docs/:id/:kind',auth,handle(async(req,res)=>{
      const kind=req.params.kind;
      if (kind!=='receipt'&&kind!=='acknowledgment') throw new PaymentError('Payment document unavailable.',404);
      const viewer=actor(req);
      const document=paymentDocument(db,viewer,id(req));
      const quote=readQuotationDocument(db,viewer,document.quote.id,document.quote.revision);
      const {reference,pdf}=await renderPaymentDocument(document,quote,kind);
      res.type('application/pdf').attachment(reference+'.pdf').send(pdf);
    }));
    if (party==='admin') {
      router.get(root+'/companies',auth,handle((req,res)=>res.json(paymentCompanies(db,search(req),page(req)))));
      router.get(root+'/queue',auth,handle((req,res)=>res.json(paymentClaimDirectory(db,null,'pending',search(req),page(req),req.query.attention==='reported'))));
      router.get(root+'/companies/:companyId',auth,handle((req,res)=>res.json(companyPaymentSummary(db,company(req)))));
      router.get(root+'/companies/:companyId/records',auth,handle((req,res)=>{
        const section=req.query.section??'obligations';
        const org=company(req),query=search(req),offset=page(req);
        if (section==='obligations') return res.json(listPayments(db,actor(req),query,offset,'',org));
        if (section==='reconciliation'||section==='audit') return res.json(companyPaymentHistory(db,org,section,query,offset));
        if (section==='pending'||section==='verified'||section==='rejected'||section==='reversed')
          return res.json(paymentClaimDirectory(db,org,section,query,offset));
        throw new PaymentError('Unknown payment section.',400);
      }));
      router.get(tokenRoot+'/companies',auth,handle((req,res)=>res.json(tokenCompanies(db,search(req),page(req)))));
      router.get(tokenRoot+'/companies/:companyId',auth,handle((req,res)=>res.json(companyTokenSummary(db,company(req)))));
      router.get(tokenRoot+'/companies/:companyId/pending',auth,handle((req,res)=>res.json(
        listPendingPurchases(db,actor(req),company(req),search(req),page(req)))));
      router.post(root+'/claims/:id/decision',auth,handle((req,res)=>{
        const result=decidePayment(db,actor(req).userId,id(req),body(req));
        publish(result.notices);
        res.json({success:true});
      }));
      router.post(root+'/claims/:id/reversal',auth,handle((req,res)=>{
        const result=reversePayment(db,actor(req).userId,id(req),body(req));
        publish(result.notices);
        res.json({success:true});
      }));
      router.post(root+'/:id/:revision/unallocated',auth,handle((req,res)=>{
        recordUnallocatedCredit(db,actor(req).userId,id(req),revision(req),body(req));
        res.json({success:true});
      }));
    }
    router.get(tokenRoot+'/:id/units',auth,handle((req,res)=>res.json(listEntitlementUnits(db,actor(req),id(req),
      integer(req.query.page??'0',0,Math.floor((Number.MAX_SAFE_INTEGER-1)/20)),typeof req.query.company==='string'?req.query.company:null))));
    router.get(tokenRoot+'/:id/:ordinal',auth,handle((req,res)=>res.json(
      entitlementFunding(db,actor(req),id(req),integer(req.params.ordinal,1,Number.MAX_SAFE_INTEGER)))));
    router.post(root+'/claims/:id/report',auth,handle((req,res)=>{
      publish(reportPaymentClaim(db,actor(req),id(req),body(req)).notices);
      res.json({success:true});
    }));
    router.get(root+'/:id/:revision',auth,handle((req,res)=>res.json(readPayment(db,actor(req),id(req),revision(req),page(req),
      party==='admin'&&typeof req.query.company==='string'?req.query.company:undefined,
      typeof req.query.claim==='string'?req.query.claim:undefined))));
    router.post(root+'/:id/:revision/claims',auth,handle((req,res)=>{
      const result=submitPayment(db,id(req),revision(req),body(req),actor(req));
      publish(result.notices);
      res.status(201).json({id:result.id});
    }));
    router.post(root+'/:id/:revision/link',auth,handle((req,res)=>{
      const result=manageFinanceLink(db,actor(req),id(req),revision(req),body(req));
      publish(result.notices);
      res.json({link:result.link,expiresAt:result.expiresAt});
    }));
  }
  const remote=(req:Request)=>{
    const source=req.socket.remoteAddress??'unknown';
    if (!req.secure&&!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(source))
      throw new PaymentError('Finance access requires a secure connection.',403);
    return source;
  };
  router.get('/finance/payment',handle((req,res)=>{
    res.json(financeCapability(db,req.get('authorization'),remote(req),false).view);
  }));
  router.post('/finance/payment',handle((req,res)=>{
    const {capability}=financeCapability(db,req.get('authorization'),remote(req),true);
    const result=submitPayment(db,capability.obligation_id,capability.quote_revision,body(req),capability);
    publish(result.notices);
    res.status(201).json({success:true});
  }));
  return router;
}
