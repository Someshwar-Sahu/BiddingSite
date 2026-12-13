import {Router,type Request,type Response,type NextFunction} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {requireAdminAuth,requireCustomerAuth,type UserSession} from '../auth.js';
import {requireCompanyFee} from './fee-agreements.routes.js';
import {companyPayLaterOverview,decideCredit,eligibleCreditQuotations,financialQuoteView,listCreditRequests,requestCredit,reserveAuctionToken} from '../billing/auction-finance.js';
import {PaymentError,type PaymentActor} from '../billing/payments.js';
import {publishNotification} from '../notifications.js';

export function createAuctionFinanceRouter(db:Database.Database,io:Server) {
  const router=Router();
  const handle=(work:(req:Request,res:Response)=>void)=>(req:Request,res:Response,next:NextFunction)=>{
    res.set('Cache-Control','no-store');
    try {work(req,res);}
    catch(error) {
      if (error instanceof PaymentError) res.status(error.status).json({error:error.message});
      else next(error);
    }
  };
  const search=(req:Request)=>typeof req.query.q==='string'?req.query.q.trim().toLowerCase().slice(0,120):'';
  const page=(req:Request)=>integer(req.query.page??'0',0,10_000);
  const revision=(req:Request)=>integer(req.params.revision,1,Number.MAX_SAFE_INTEGER);
  const publish=(notices:Parameters<typeof publishNotification>[1][])=>notices.forEach(notice=>publishNotification(io,notice));
  for (const party of ['admin','customer'] as const) {
    const root='/'+party+'/billing/pay-later';
    const auth=party==='admin'?[requireAdminAuth(db)]:[requireCustomerAuth(db),requireCompanyFee(db)];
    const actor=(req:Request):PaymentActor=>{
      const route=req as Request&{adminUser:UserSession;customerUser:UserSession;customerOrgId?:string};
      if (party==='admin') return {party,userId:route.adminUser.userId};
      if (!route.customerOrgId) throw new PaymentError('Company unavailable.',403);
      return {party,userId:route.customerUser.userId,org:route.customerOrgId};
    };
    router.get(root,...auth,handle((req,res)=>{
      const org=typeof req.query.company==='string'?req.query.company:null;
      if (party==='admin'&&org&&!db.prepare('SELECT 1 FROM organizations WHERE id=?').get(org))
        throw new PaymentError('Company unavailable.',404);
      const status=typeof req.query.status==='string'?req.query.status:'';
      if (!['','pending','approved','rejected','withdrawn'].includes(status)) throw new PaymentError('Choose a valid request status.',400);
      res.json(listCreditRequests(db,actor(req),org,search(req),page(req),status));
    }));
    router.get(root+'/quotation/:id/:revision',...auth,handle((req,res)=>{
      res.json(financialQuoteView(db,actor(req),String(req.params.id),revision(req)));
    }));
    router.post(root+'/request/:id/decision',...auth,handle((req,res)=>{
      const outcome=decideCredit(db,actor(req),String(req.params.id),body(req));
      publish(outcome.notices);
      res.json({success:true});
    }));
    if (party==='admin') {
      router.get(root+'/companies',...auth,handle((req,res)=>{
        const state=typeof req.query.state==='string'?req.query.state:'';
        if (!['','disabled','enabled','exhausted','overdue','grace','suspended'].includes(state))
          throw new PaymentError('Choose a valid eligibility filter.',400);
        const rows:{id:string;name:string;email:string;pending:number;state:string;used:number;available:number;overdue:number;capacity:number}[]=[];
        let skip=page(req)*20;
        const candidates=db.prepare(`SELECT o.id,o.name,o.email,(SELECT count(*) FROM billing_credit_requests r
          LEFT JOIN billing_credit_decisions d ON d.request_id=r.id WHERE r.organization_id=o.id AND d.request_id IS NULL) AS pending
          FROM organizations o WHERE instr(lower(o.name||' '||o.id||' '||coalesce(o.email,'')),?)>0
          ORDER BY lower(o.name),o.id`).iterate(search(req)) as Iterable<{id:string;name:string;email:string;pending:number}>;
        for (const company of candidates) {
          if (!state&&skip>0) {skip--;continue;}
          const summary=companyPayLaterOverview(db,company.id);
          if (state&&summary.state!==state) continue;
          if (skip>0) {skip--;continue;}
          rows.push({...company,state:summary.state,used:summary.used,available:summary.available,
            overdue:summary.overdue.length,capacity:summary.policy.capacity});
          if (rows.length===21) break;
        }
        res.json({rows:rows.slice(0,20),more:rows.length>20});
      }));
    } else {
      router.get(root+'/eligible',...auth,handle((req,res)=>{
        const current=actor(req);
        if (current.party!=='customer') throw new PaymentError('Customer access required.',403);
        res.json(eligibleCreditQuotations(db,current,page(req)));
      }));
      router.post(root+'/quotation/:id/:revision/request',...auth,handle((req,res)=>{
        const result=requestCredit(db,actor(req),String(req.params.id),revision(req),body(req));
        publish(result.notices);
        res.json({id:result.id});
      }));
      router.post(root+'/quotation/:id/:revision/token',...auth,handle((req,res)=>{
        const result=reserveAuctionToken(db,actor(req),String(req.params.id),revision(req),body(req));
        publish(result.notices);
        res.json({success:true});
      }));
    }
  }
  return router;
}

function body(req:Request):Record<string,unknown> {
  if (!req.body||typeof req.body!=='object'||Array.isArray(req.body)) throw new PaymentError('Provide financial arrangement details as JSON.',400);
  return req.body as Record<string,unknown>;
}

function integer(raw:unknown,min:number,max:number) {
  const value=typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):NaN;
  if (!Number.isSafeInteger(value)||value<min||value>max) throw new PaymentError('Invalid record lookup.',400);
  return value;
}
