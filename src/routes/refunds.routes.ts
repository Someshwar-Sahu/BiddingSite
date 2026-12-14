import {Router,type NextFunction,type Request,type Response} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {requireAdminAuth,requireCustomerAuth,type UserSession} from '../auth.js';
import {cancelAuction,cancellationView,publishCancellation} from '../billing/cancellations.js';
import {PaymentError,type PaymentActor} from '../billing/payments.js';
import {readQuotationDocument} from '../billing/quotations.js';
import {renderRefundDocument} from '../billing/refund-pdf.js';
import {decideRefund,issueCancellationPass,listRefunds,readRefund,refundCompanies,refundDocument,requestRefund} from '../billing/refunds.js';
import {BillingSettingsError} from '../billing/settings-history.js';
import {publishNotification} from '../notifications.js';
import {requireCompanyFee} from './fee-agreements.routes.js';

function body(req:Request) {
  if (!req.body||typeof req.body!=='object'||Array.isArray(req.body)) throw new PaymentError('Provide details as JSON.',400);
  return req.body as Record<string,unknown>;
}

export function createRefundRouter(db:Database.Database,io:Server) {
  const router=Router();
  const handle=(work:(req:Request,res:Response)=>unknown)=>async(req:Request,res:Response,next:NextFunction)=>{
    res.set('Cache-Control','no-store');
    try {await work(req,res);}
    catch(error) {
      if (error instanceof PaymentError||error instanceof BillingSettingsError) {
        res.status(error.status).json({error:error.message,...(error instanceof BillingSettingsError?
          {code:error.code,lockedUntil:error.lockedUntil}: {})});
      } else next(error);
    }
  };
  const publish=(result:{id:string;notices:Parameters<typeof publishNotification>[1][]},res:Response)=>{
    for (const notice of result.notices) publishNotification(io,notice);
    res.json({id:result.id});
  };
  for (const party of ['admin','customer'] as const) {
    const auth=party==='admin'?requireAdminAuth(db):requireCustomerAuth(db);
    function actor(req:Request):PaymentActor {
      const route=req as Request&{adminUser:UserSession;customerUser:UserSession;customerOrgId?:string};
      if (party==='admin') return {party,userId:route.adminUser.userId};
      if (!route.customerOrgId) throw new PaymentError('Company unavailable.',403);
      return {party,userId:route.customerUser.userId,org:route.customerOrgId};
    }
    const root='/'+party+'/billing/refunds';
    const auction='/'+party+'/auctions/:id/cancellation';
    const procurement=party==='customer'?[auth,requireCompanyFee(db)]:[auth];
    router.get(auction,...procurement,handle((req,res)=>res.json(cancellationView(db,String(req.params.id),actor(req)))));
    if (party==='customer') {
      router.post(auction,...procurement,handle((req,res)=>{
        const viewer=actor(req),id=String(req.params.id);
        publishCancellation(db,io,cancelAuction(db,id,viewer,body(req)));
        res.json(cancellationView(db,id,viewer));
      }));
      router.post(auction+'/pass',auth,handle((req,res)=>publish(issueCancellationPass(db,String(req.params.id),actor(req),body(req)),res)));
      router.post(root,auth,handle((req,res)=>publish(requestRefund(db,actor(req),body(req)),res)));
    }
    const query=(req:Request,key:string,max:number)=>{
      const value=req.query[key];
      return typeof value==='string'?value.trim().slice(0,max):'';
    };
    const page=(req:Request)=>{
      const raw=query(req,'page',8),page=raw?Number(raw):0;
      if (!/^\d*$/.test(raw)||page>10_000) throw new PaymentError('Invalid refund page.',400);
      return page;
    };
    if (party==='admin') router.get(root+'/companies',auth,handle((req,res)=>res.json(
      refundCompanies(db,query(req,'q',120),page(req),query(req,'company',200)||null))));
    router.get(root,auth,handle((req,res)=>res.json(listRefunds(db,actor(req),party==='admin'?query(req,'company',200)||null:null,
      query(req,'status',24),query(req,'q',120),page(req)))));
    router.get(root+'/:id',auth,handle((req,res)=>res.json(readRefund(db,String(req.params.id),actor(req)))));
    router.post(root+'/:id/decision',auth,handle((req,res)=>publish(decideRefund(db,String(req.params.id),actor(req),body(req)),res)));
    router.get(root+'/:id/document',auth,handle(async(req,res)=>{
      const viewer=actor(req);
      const raw=req.query.event;
      const event=raw===undefined?undefined:typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):NaN;
      if (event!==undefined&&(!Number.isSafeInteger(event)||event<1)) throw new PaymentError('Invalid refund document reference.',400);
      const data=refundDocument(db,String(req.params.id),viewer,event);
      const quote=readQuotationDocument(db,viewer,data.row.obligation_id,data.row.quote_revision);
      const {reference,pdf}=await renderRefundDocument(data,quote);
      res.type('application/pdf').attachment(reference+'.pdf').send(pdf);
    }));
  }
  return router;
}
