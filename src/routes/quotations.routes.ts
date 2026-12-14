import {Router,type Request,type Response,type NextFunction} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {requireAdminAuth,requireCustomerAuth,type UserSession} from '../auth.js';
import {attachQuotationSource,changeQuotation,createTokenQuotation,listQuotations,quotationForProcurement,QuotationError,readQuotation,readQuotationDocument,tokenQuotationCompanies} from '../billing/quotations.js';
import {renderQuotation} from '../billing/quotation-pdf.js';
import {publishNotification} from '../notifications.js';

export function createQuotationRouter(db:Database.Database,io:Server) {
  const router=Router();
  const handle=(work:(req:Request,res:Response)=>unknown)=>
    async(req:Request,res:Response,next:NextFunction)=>{
      res.set('Cache-Control','no-store');
      try {await work(req,res);}
      catch(error) {
        if (error instanceof QuotationError) res.status(error.status).json({error:error.message});
        else next(error);
      }
    };
  for (const party of ['admin','customer'] as const) {
    const root='/'+party+'/billing/quotations';
    const auth=party==='admin'?requireAdminAuth(db):requireCustomerAuth(db);
    const actor=(req:Request)=>{
      const route=req as Request&{adminUser:UserSession;customerUser:UserSession;customerOrgId?:string};
      return {party,userId:(party==='admin'?route.adminUser:route.customerUser).userId,org:party==='customer'?route.customerOrgId:undefined};
    };
    router.get(root,auth,handle((req,res)=>{
      const page=Number(req.query.page??0);
      if (!Number.isSafeInteger(page)||page<0||page>1_000_000) throw new QuotationError('Invalid page.',400);
      const viewer=actor(req);
      if (party==='admin'&&typeof req.query.company==='string'&&req.query.company) viewer.org=req.query.company;
      res.json(listQuotations(db,viewer,typeof req.query.q==='string'?req.query.q.trim().slice(0,120):'',page,
        typeof req.query.status==='string'?req.query.status:'',req.query.kind==='token'?'token':req.query.kind==='service'?'service':''));
    }));
    router.get(root+'/procurement/:kind/:source',auth,handle((req,res)=>{
      res.json(quotationForProcurement(db,actor(req),String(req.params.kind),String(req.params.source)));
    }));
    if (party==='admin') {
      router.get(root+'/token-companies',auth,handle((req,res)=>{
        res.json(tokenQuotationCompanies(db,typeof req.query.q==='string'?req.query.q.trim().slice(0,120):''));
      }));
      router.post(root+'/token',auth,handle((req,res)=>{
        const {id,notices}=createTokenQuotation(db,actor(req),req.body?.organizationId,req.body?.quantity,req.body?.operationId,req.body?.expectedUnitPricePaise);
        notices.forEach(notice=>publishNotification(io,notice));
        res.json({id});
      }));
    }
    if (party==='admin') router.post(root+'/source',auth,handle((req,res)=>{
      res.json({id:attachQuotationSource(db,actor(req),req.body?.source)});
    }));
    router.get(root+'/:id',auth,handle((req,res)=>res.json(readQuotation(db,actor(req),String(req.params.id)))));
    router.post(root+'/:id',auth,handle((req,res)=>{
      const result=changeQuotation(db,actor(req),String(req.params.id),req.body??{});
      result.notices.forEach(notice=>publishNotification(io,notice));
      res.json({revision:result.revision});
    }));
    router.get(root+'/:id/:revision/pdf',auth,handle(async(req,res)=>{
      const revision=Number(req.params.revision);
      if (!Number.isSafeInteger(revision)||revision<1) throw new QuotationError('Quotation unavailable.',404);
      const document=readQuotationDocument(db,actor(req),String(req.params.id),revision);
      const pdf=await renderQuotation(document);
      res.type('application/pdf').attachment(`${document.row.reference}_v${revision}.pdf`).send(pdf);
    }));
  }
  return router;
}
