import {recordSchedule,hasBids,publishEdit,supplierUpdate} from '../schedule-changes.js';
import { responsibleRecipient } from '../responsibility.js';
import { randomUUID } from 'node:crypto';
import type { Router, Request, Response } from 'express';
import type Database from 'better-sqlite3';
import type { Server } from 'socket.io';
import { amendmentPlan, legacyAmendmentChanges, reviewToken, type Snapshot } from '../amendment-plan.js';
import { TenderWorkflowError, tenderSchedule } from '../tender-specifications.js';
import { createNotification,persistNotification,publishNotification } from '../notifications.js';
import { refreshActiveInvitations } from '../auction-invitations.js';

function json<T>(value:string|null,fallback:T):T {
  try { return value?JSON.parse(value):fallback; } catch {return fallback;}
}
const types=['reschedule','quantity_ceiling','delivery_terms','comprehensive','general'];
const states=['pending_review','approved','rejected'];
const pageSize=12;

export function registerAmendmentRoutes(router:Router,db:Database.Database,io:Server|undefined,
  canAmend:(req:Request,id:string)=>boolean) {
  const auctionByCompany=db.prepare('SELECT * FROM auctions WHERE id=? AND customer_org_id=?');
  const amendmentById=db.prepare('SELECT * FROM tender_amendments WHERE id=?');
  const select=`SELECT m.*,a.auction_type,a.title AS auction_title,a.status AS auction_status,o.name AS customer_org_name
    FROM tender_amendments m LEFT JOIN auctions a ON a.id=m.auction_id AND a.customer_org_id=m.customer_org_id
    JOIN organizations o ON o.id=m.customer_org_id`;
  const org=(req:Request)=>String((req as any).customerOrgId||'');
  const wrap=(fn:(req:Request,res:Response)=>void)=>(req:Request,res:Response)=>{
    try {fn(req,res);} catch(error) {
      if (error instanceof TenderWorkflowError) res.status(error.status).json({error:error.message});
      else {console.error('Amendment request could not be processed.');
        res.status(500).json({error:'Unable to process the amendment request.'});}
    }
  };
  function locked(auction:any) {
    if (!auction) throw new TenderWorkflowError('Linked auction is unavailable.',404);
    const schedule=tenderSchedule(auction.scheduled_start,auction.duration_minutes,true);
    if (auction.status!=='scheduled'||!schedule||hasBids(db,auction.id))
      throw new TenderWorkflowError('The scheduled auction is no longer eligible for an amendment.',409);
  }
  function future(schedule:ReturnType<typeof amendmentPlan>['schedule']) {
    if (schedule && schedule.start.getTime()<=Date.now())
      throw new TenderWorkflowError('The proposed start time must be strictly in the future. Submit a revised schedule.',409);
  }
  function present(row:any,admin=false,summaryOnly=false) {
    const {details_json,requested_snapshot_json,applied_snapshot_json,...rest}=row;
    const details=json<any>(details_json,{})??{};
    const requested=json<Snapshot|null>(requested_snapshot_json,null);
    const applied=json<Snapshot|null>(applied_snapshot_json,null);
    const requestedChanges=requested?.changes??legacyAmendmentChanges(row.amendment_type,details);
    const summary=[...new Set(requestedChanges.map(change=>change.label))];
    if (summaryOnly) {
      const {id,auction_id,auction_title,amendment_type,created_at,status}=rest;
      return {id,auction_id,auction_type:rest.auction_type,auction_title,amendment_type,created_at,status,
        decided_at:rest.decided_at??rest.applied_at,summary};
    }
    let review: {changes:Snapshot['changes'];live:boolean;token:string|null;blocked:string|null}|undefined;
    if (admin && row.status==='pending_review') {
      review={changes:requestedChanges,live:false,token:null,blocked:null};
      try {
        const auction=auctionByCompany.get(row.auction_id,row.customer_org_id);
        locked(auction);
        const plan=amendmentPlan(db,auction,row.amendment_type,details);
        review.changes=plan.snapshot.changes;
        review.live=true;
        future(plan.schedule);
        if (requested && requested.baseline!==plan.snapshot.baseline)
          throw new TenderWorkflowError('The auction changed since the request. Decline this amendment and request a fresh submission.',409);
        review.token=reviewToken(row.id,plan.snapshot);
      } catch(error) {
        if (!(error instanceof TenderWorkflowError)) throw error;
        review.blocked=error.message;
      }
    }
    return {...rest,decided_at:rest.decided_at??rest.applied_at,details,summary,
      requested_changes:requestedChanges,has_original:!!requested,applied_changes:applied?.changes??null,review};
  }

  router.get('/customer/amendments',wrap((req,res)=>{
    const rawPage=req.query.page??'1',status=req.query.status??'all';
    const type=req.query.auction_type??'';
    if (typeof type!=='string'||!['','reverse','forward'].includes(type))
      throw new TenderWorkflowError('Invalid auction type filter.');
    if (typeof rawPage!=='string'||!/^[1-9]\d{0,7}$/.test(rawPage)||typeof status!=='string'||
      (status!=='all'&&!states.includes(status))) throw new TenderWorkflowError('Invalid amendment page or status.');
    const page=Number(rawPage);
    const q=typeof req.query.q==='string'?req.query.q.trim().slice(0,180).toLowerCase():'';
    const where=`WHERE m.customer_org_id=? AND (?='all' OR m.status=?) AND (?='' OR a.auction_type=?)
      AND (?='' OR instr(lower(m.id||' '||m.auction_id||' '||coalesce(a.title,'')||' '||m.reason||' '||m.amendment_type||' '||coalesce(m.admin_notes,'')),?)>0)`;
    const params=[org(req),status,status,type,type,q,q];
    const total=db.prepare(`SELECT COUNT(*) FROM tender_amendments m LEFT JOIN auctions a
      ON a.id=m.auction_id AND a.customer_org_id=m.customer_org_id ${where}`).pluck().get(...params);
    const rows=db.prepare(`${select} ${where} ORDER BY m.created_at DESC,m.rowid DESC LIMIT ? OFFSET ?`)
      .all(...params,pageSize,(page-1)*pageSize);
    res.json({amendments:rows.map(row=>present(row,false,true)),total,page,pageSize});
  }));

  router.get('/customer/amendments/:id',wrap((req,res)=>{
    const row=db.prepare(`${select} WHERE m.customer_org_id=? AND m.id=?`).get(org(req),req.params.id);
    if (!row) throw new TenderWorkflowError('Amendment request is unavailable.',404);
    res.json({amendment:present(row)});
  }));

  router.get('/admin/amendments',wrap((req,res)=>{
    const status=req.query.status;
    if (status!==undefined && (typeof status!=='string'||!states.includes(status)))
      throw new TenderWorkflowError('Invalid amendment status.');
    const rows=db.prepare(`${select} ${status?'WHERE m.status=?':''} ORDER BY m.created_at DESC,m.rowid DESC`).all(...(status?[status]:[]));
    res.json({amendments:rows.map(row=>present(row))});
  }));

  router.get('/admin/amendments/:id',wrap((req,res)=>{
    const row=db.prepare(`${select} WHERE m.id=?`).get(req.params.id);
    if (!row) throw new TenderWorkflowError('Amendment request is unavailable.',404);
    res.json({amendment:present(row,true)});
  }));

  router.post('/customer/auctions/:id/amendments',wrap((req,res)=>{
    const {amendment_type:type,details,reason}=req.body??{};
    if (req.body?.auction_type!==undefined) throw new TenderWorkflowError('Auction type is locked.',409);
    if (!types.includes(type)||typeof reason!=='string'||!reason.trim()) throw new TenderWorkflowError('Select an amendment category and provide a business justification.');
    const company=org(req), id=`amd_${randomUUID()}`, auctionId=String(req.params.id);
    const auction=db.transaction(()=>{
      const current=auctionByCompany.get(auctionId,company) as any;
      if (!current) throw new TenderWorkflowError('Auction not found or unauthorized for your company.',404);
      if (!canAmend(req,auctionId)) throw new TenderWorkflowError('Only the responsible buyer may request an amendment.',403);
      locked(current);
      const plan=amendmentPlan(db,current,type,details);
      future(plan.schedule);
      const requestedBy=db.prepare("SELECT full_name FROM platform_users WHERE id=? AND organization_id=? AND role='customer'")
        .pluck().get((req as any).customerUser.userId,company);
      db.prepare(`INSERT INTO tender_amendments (id,auction_id,customer_org_id,amendment_type,details_json,reason,requested_by_name,requested_snapshot_json)
        VALUES (?,?,?,?,?,?,?,?)`).run(id,auctionId,company,type,JSON.stringify(details),reason.trim(),
        requestedBy??null,JSON.stringify(plan.snapshot));
      return current;
    }).immediate();
    createNotification(db,io||null,{
      recipient_role:'admin',title:`New Tender Amendment Request: ${auctionId}`,
      message:`Corporate buyer requested a change to "${auction.title}".`,type:'amendment_request',reference_id:auctionId,
      target_url:`/admin/auctions?reviewAmendment=${encodeURIComponent(id)}`,
    });
    res.status(201).json({success:true,amendmentId:id,message:'Tender amendment request submitted to NexTrade Operations Desk.'});
  }));

  function decide(req:Request,res:Response,approved:boolean) {
    if (req.body?.auction_type!==undefined) throw new TenderWorkflowError('Auction type is locked.',409);
    const notes=typeof req.body?.admin_notes==='string'?req.body.admin_notes.trim():'';
    let changedId='';
    const notice=db.transaction(()=>{
      const row=amendmentById.get(req.params.id) as any;
      if (!row) throw new TenderWorkflowError('Amendment request not found.',404);
      if (row.status!=='pending_review') throw new TenderWorkflowError('This amendment has already been decided.',409);
      let applied:string|null=null;
      if (approved) {
        const auction=auctionByCompany.get(row.auction_id,row.customer_org_id) as any;
        locked(auction);
        const plan=amendmentPlan(db,auction,row.amendment_type,json(row.details_json,{}));
        future(plan.schedule);
        const requested=json<Snapshot|null>(row.requested_snapshot_json,null);
        if (requested && requested.baseline!==plan.snapshot.baseline)
          throw new TenderWorkflowError('The auction changed since the request. Decline this amendment and request a fresh submission.',409);
        if (req.body?.review_token!==reviewToken(row.id,plan.snapshot))
          throw new TenderWorkflowError('Reopen the amendment and review the current changes before approving.',409);
        if (plan.schedule) {
          const {start,end,minutes}=plan.schedule;
          db.prepare(`UPDATE auctions SET reschedule_required=0,scheduled_start=?,scheduled_end=?,current_end=?,duration_minutes=?
            WHERE id=?`).run(start.toISOString(),end.toISOString(),end.toISOString(),minutes,row.auction_id);
          refreshActiveInvitations(db,row.auction_id,true);
        }
        for (const lot of plan.lotUpdates) {
          db.prepare(`UPDATE lots SET quantity=coalesce(?,quantity),reserve_price=coalesce(?,reserve_price),
            bid_step=coalesce(?,bid_step) WHERE id=? AND auction_id=?`)
            .run(lot.quantity,lot.reserve_price,lot.bid_decrement,lot.id,row.auction_id);
        }
        if (Object.keys(plan.terms).length) db.prepare(`UPDATE auctions SET delivery_location=coalesce(?,delivery_location),
          special_instructions=coalesce(?,special_instructions) WHERE id=?`)
          .run(plan.terms.delivery_location??null,plan.terms.special_instructions??null,row.auction_id);
        locked(auction);
        future(plan.schedule);
        db.prepare('UPDATE auctions SET edit_version=edit_version+1 WHERE id=?').run(row.auction_id);
        recordSchedule(db,auction,(req as any).adminUser.userId,'Approved amendment');
        if(!auction.reschedule_required || plan.schedule) supplierUpdate(db,row.auction_id,'changed');
        changedId=row.auction_id;
        applied=JSON.stringify(plan.snapshot);
      }
      db.prepare(`UPDATE tender_amendments SET status=?,admin_notes=?,applied_snapshot_json=?,
        applied_at=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE applied_at END,decided_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(approved?'approved':'rejected',notes||null,applied,Number(approved),row.id);
      return persistNotification(db,{
      recipient_role:'customer',...responsibleRecipient(db,row.customer_org_id,'auction',row.auction_id),type:'amendment_decision',reference_id:row.auction_id,
      title:`Amendment ${approved?'Approved & Applied':'Declined'}: ${row.auction_id}`,
      message:`NexTrade Operations ${approved?'approved and applied':'declined'} your requested changes for ${row.auction_id}.`,
      target_url:`/customer/dashboard?tab=amendments&amendmentId=${encodeURIComponent(row.id)}`,
    });
    }).immediate();
    publishNotification(io??null,notice);
    if(changedId) publishEdit(db,io,changedId);
    res.json({success:true,message:approved?'Amendment approved and applied.':'Amendment declined.'});
  }
  router.post('/admin/amendments/:id/approve',wrap((req,res)=>decide(req,res,true)));
  router.post('/admin/amendments/:id/reject',wrap((req,res)=>decide(req,res,false)));
}
