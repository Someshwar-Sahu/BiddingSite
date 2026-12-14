import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {parseUtcTimestamp} from '../auction-repository.js';
import {canManageProcurement,responsibleRecipient} from '../responsibility.js';
import {persistNotification,publishNotification} from '../notifications.js';
import {emitScopedAuctionStatus} from '../sockets/auction-events.js';
import {sendEmail} from '../email-service.js';
import {isPlaceholderVendorEmail} from '../vendor-onboarding.js';
import {approvedPaymentDeadline,latestAuctionQuote} from './auction-finance.js';
import {canManagePayment,PaymentError,paymentBalance,paymentQuote,pendingPayment,revokeQuoteLinks,type PaymentActor} from './payments.js';

type Auction={id:string;title:string;customer_org_id:string|null;status:string;scheduled_start:string;current_end:string;responsible_user_id:string|null};
type Cancellation={auction_id:string;organization_id:string|null;obligation_id:string|null;quote_revision:number|null;actor_id:string;
  operation_id:string;previous_status:string;schedule:string;cutoff_minutes:number;classification:string;reason:string;evidence:string|null;eligible:number;recorded_at:number};

export function operationKey(value:unknown) {
  if (typeof value!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value))
    throw new PaymentError('A valid operation reference is required.',400);
  return value.toLowerCase();
}

export function requiredReason(value:unknown,max=500) {
  if (typeof value!=='string'||!value.trim()||value.trim().length>max) throw new PaymentError('Enter a reason of up to '+max+' characters.',400);
  return value.trim();
}

function readAuction(db:Database.Database,id:string,actor:PaymentActor) {
  const auction=db.prepare('SELECT * FROM auctions WHERE id=? AND (? IS NULL OR customer_org_id=?)')
    .get(id,actor.party==='customer'?actor.org:null,actor.party==='customer'?actor.org:null) as Auction|undefined;
  if (!auction) throw new PaymentError('Auction unavailable.',404);
  return auction;
}

function allowedBuyer(db:Database.Database,auction:Auction,actor:PaymentActor) {
  if (actor.party==='admin') return true;
  const user=db.prepare("SELECT managed_employee FROM platform_users WHERE id=? AND organization_id=? AND role='customer' AND status='active'")
    .get(actor.userId,actor.org) as {managed_employee:number}|undefined;
  return Boolean(user&&canManageProcurement({userId:actor.userId,managedEmployee:Boolean(user.managed_employee)},auction.responsible_user_id));
}

function cutoffMinutes(db:Database.Database,auction:Auction,quote:ReturnType<typeof latestAuctionQuote>) {
  if (quote) return Number(db.prepare('SELECT cancellation_cutoff_minutes FROM billing_quote_acceptances WHERE obligation_id=? AND quote_revision=?')
    .pluck().get(quote.id,quote.revision));
  return Number(db.prepare(`SELECT coalesce(c.cancellation_cutoff_minutes,p.cancellation_cutoff_minutes)
    FROM billing_policy_defaults p LEFT JOIN billing_company_policies c ON c.organization_id=? WHERE p.singleton=1`)
    .pluck().get(auction.customer_org_id));
}

export function cancellationOutcome(db:Database.Database,id:string) {
  const cancellation=db.prepare('SELECT * FROM billing_cancellations WHERE auction_id=?').get(id) as Cancellation|undefined;
  if (!cancellation) return null;
  const {obligation_id:obligation,quote_revision:revision,organization_id:org}=cancellation;
  const quote=obligation&&revision&&org?paymentQuote(db,obligation,revision,org):null;
  const balance=quote?paymentBalance(db,quote):null;
  const pending=Boolean(quote&&pendingPayment(db,quote));
  const reserved=db.prepare('SELECT issue_id,ordinal FROM billing_entitlement_reservations WHERE obligation_id=?').get(obligation);
  const restored=Boolean(reserved&&db.prepare('SELECT 1 FROM billing_entitlement_restorations WHERE obligation_id=?').get(obligation));
  const pass=db.prepare('SELECT id FROM billing_auction_passes WHERE auction_id=?').pluck().get(id) as string|undefined;
  const refund=db.prepare("SELECT id,status FROM billing_refund_status WHERE auction_id=? AND status NOT IN ('withdrawn','rejected')").get(id);
  const settled=Boolean(balance&&balance.cashApplied+balance.tdsApplied===balance.due);
  const eligible=Boolean(cancellation.eligible&&!pending&&!reserved);
  const cash=eligible?balance?.cashApplied??0:0;
  const state=pending?'reconciliation':restored?'token_restored':reserved?'token_retained':
    !cancellation.eligible?'retained':pass?'pass_issued':refund?'refund_requested':cash||eligible&&settled?'relief_available':'released';
  return {cancellation,reference:quote?.reference??null,eligibleCash:cash,tds:balance?.tdsApplied??0,pass,refund,state,
    canChoosePass:eligible&&settled&&!pass&&!refund,canRequestRefund:cash>0&&!pass&&!refund};
}

export function cancellationView(db:Database.Database,id:string,actor:PaymentActor,now=Date.now()) {
  const auction=readAuction(db,id,actor);
  const quote=latestAuctionQuote(db,id);
  const cutoff=cutoffMinutes(db,auction,quote);
  const start=parseUtcTimestamp(auction.scheduled_start).getTime();
  const deadline=start-cutoff*60_000;
  const validDeadline=Number.isFinite(deadline)&&Math.abs(deadline)<=8.64e15;
  const outcome=cancellationOutcome(db,id);
  const balance=quote?paymentBalance(db,quote):null;
  const approvedCredit=quote&&approvedPaymentDeadline(db,quote);
  const before=auction.status==='scheduled'&&now<start&&now<=deadline;
  const buyerAllowed=allowedBuyer(db,auction,actor);
  const canChoose=Boolean(quote&&canManagePayment(db,quote,actor));
  return {auction:{id,title:auction.title,status:auction.status,schedule:auction.scheduled_start},
    deadline:validDeadline?deadline:null,cutoff,canCancel:!outcome&&buyerAllowed&&(actor.party==='admin'?
      ['scheduled','live','extended','ended'].includes(auction.status):before),
    reason:outcome?'A cancellation or relief decision is recorded.':!buyerAllowed?'Only the responsible buyer can cancel this auction.':
      !before&&actor.party==='customer'?'The self-service cancellation window has closed. Contact NexTrade Operations.':null,
    outcome:outcome&&{...outcome,cancellation:{...outcome.cancellation,operation_id:undefined,
      evidence:actor.party==='admin'?outcome.cancellation.evidence:undefined},
      canChoosePass:canChoose&&outcome.canChoosePass,canRequestRefund:canChoose&&outcome.canRequestRefund},
    balance,token:Boolean(quote?.token_covered),
    arrangement:!quote?'No accepted quotation':quote.token_covered?'Auction token':
      balance&&balance.cashApplied+balance.tdsApplied===balance.due?'Verified settlement':
      approvedCredit?'Approved pay-later':balance?.cashApplied?'Partial payment':'Upfront payment'};
}

export function cancelAuction(db:Database.Database,id:string,actor:PaymentActor,input:Record<string,unknown>,now=Date.now()) {
  const reason=requiredReason(input.reason,1000),op=operationKey(input.operationId);
  const evidence=typeof input.evidence==='string'&&input.evidence.trim()?requiredReason(input.evidence):null;
  return db.transaction(()=>{
    const auction=readAuction(db,id,actor);
    if (!allowedBuyer(db,auction,actor)) throw new PaymentError('Only the responsible buyer may cancel this auction.',403);
    const quote=latestAuctionQuote(db,id);
    const cutoff=cutoffMinutes(db,auction,quote);
    const start=parseUtcTimestamp(auction.scheduled_start).getTime();
    const preStart=auction.status==='scheduled'&&now<start&&start-now>=cutoff*60_000;
    const classification=actor.party==='customer'?'pre_start':input.classification??'operational';
    if (!['pre_start','operational','customer_fault','platform_failure'].includes(String(classification)))
      throw new PaymentError('Choose an applicable cancellation classification.',400);
    const prior=db.prepare('SELECT * FROM billing_cancellations WHERE auction_id=?').get(id) as Cancellation|undefined;
    if (prior) {
      if (prior.operation_id===op&&prior.actor_id===actor.userId&&prior.reason===reason&&prior.classification===classification&&prior.evidence===evidence)
        return {auction,cancellation:prior,notices:[] as ReturnType<typeof persistNotification>[],changed:false};
      throw new PaymentError('A decision is already recorded for this auction.');
    }
    const failure=classification==='platform_failure';
    if (failure&&(actor.party!=='admin'||!evidence)) throw new PaymentError('Record evidence of the confirmed platform failure.',400);
    if (['live','extended'].includes(auction.status)&&parseUtcTimestamp(auction.current_end).getTime()<=now)
      throw new PaymentError('The bidding window has ended. Refresh the auction before recording relief.');
    if ((actor.party==='customer'||classification==='pre_start')&&!preStart)
      throw new PaymentError('The self-service cancellation window has closed.');
    if (!['scheduled','live','extended'].includes(auction.status)&&!(failure&&auction.status==='ended'))
      throw new PaymentError('This auction cannot be cancelled.');
    const eligible=failure||preStart&&classification!=='customer_fault';
    if (db.prepare('SELECT 1 FROM billing_cancellations WHERE operation_id=?').get(op))
      throw new PaymentError('This operation reference is already in use.');
    db.prepare(`INSERT INTO billing_cancellations(
        auction_id,organization_id,obligation_id,quote_revision,actor_id,operation_id,previous_status,schedule,
        cutoff_minutes,classification,reason,evidence,eligible,recorded_at)
      VALUES (@auction,@organization,@obligation,@revision,@actor,@operation,@previous,@schedule,
        @cutoff,@classification,@reason,@evidence,@eligible,@recordedAt)`)
      .run({auction:id,organization:auction.customer_org_id,obligation:quote?.id??null,revision:quote?.revision??null,
        actor:actor.userId,operation:op,previous:auction.status,schedule:auction.scheduled_start,
        cutoff,classification,reason,evidence,eligible:eligible?1:0,recordedAt:now});
    if (auction.status!=='ended') {
      db.prepare("UPDATE auctions SET status='cancelled',current_end=? WHERE id=?").run(new Date(now).toISOString(),id);
      db.prepare("UPDATE lots SET status='closed' WHERE auction_id=?").run(id);
      db.prepare(`INSERT INTO billing_cancellation_vendors SELECT DISTINCT ?,vendor_id FROM auction_invites
        WHERE auction_id=? AND role='vendor' AND vendor_id IS NOT NULL AND is_revoked=0`).run(id,id);
      db.prepare(`INSERT INTO billing_cancellation_mail(auction_id,vendor_id,next_attempt)
        SELECT auction_id,vendor_id,? FROM billing_cancellation_vendors WHERE auction_id=?`).run(now,id);
      db.prepare('UPDATE auction_invites SET is_revoked=1 WHERE auction_id=? AND is_revoked=0').run(id);
      if (actor.party==='admin') db.prepare(`INSERT INTO auction_admin_actions
        (auction_id,admin_user_id,action,reason,previous_status,new_status,created_at) VALUES (?,?,'cancel',?,?,'cancelled',?)`)
        .run(id,actor.userId,reason,auction.status,new Date(now).toISOString());
    }
    if (quote) {
      revokeQuoteLinks(db,quote,'auction cancellation decision',now);
      if (eligible) db.prepare(`INSERT INTO billing_entitlement_restorations
        SELECT obligation_id,?,?,? FROM billing_active_reservations WHERE obligation_id=?`).run(id,actor.userId,now,quote.id);
    }
    const notices=[persistNotification(db,{recipient_role:'admin',title:auction.status==='ended'?'Platform failure relief recorded':'Auction cancelled',
      message:auction.title,type:'auction_concluded',reference_id:id,target_url:'/admin/auction-editor?id='+encodeURIComponent(id)})];
    if (auction.customer_org_id) notices.push(persistNotification(db,{
      recipient_role:'customer',...responsibleRecipient(db,auction.customer_org_id,'auction',id),
      title:auction.status==='ended'?'Platform failure relief recorded':'Auction cancelled',message:'Review the decision and any financial options on the auction.',
      type:'auction_concluded',reference_id:id,target_url:'/customer/auctions/'+encodeURIComponent(id)}));
    return {auction,cancellation:cancellationOutcome(db,id)!.cancellation,notices,changed:true};
  }).immediate();
}

export function publishCancellation(db:Database.Database,io:Server|undefined,result:ReturnType<typeof cancelAuction>) {
  if (io&&result.changed&&result.auction.status!=='ended') {
    const id=result.auction.id;
    io.to(`auction:${id}`).emit('auction_cancelled',{auctionId:id,reason:'The auction was cancelled.'});
    const vendors=db.prepare('SELECT vendor_id FROM billing_cancellation_vendors WHERE auction_id=?').pluck().all(id) as string[];
    if (vendors.length) io.to(vendors.map(vendor=>`vendor:${vendor}`)).emit('auctions_updated');
    emitScopedAuctionStatus(io,db,id,result.auction.customer_org_id??'','cancelled');
  }
  for (const notice of result.notices) publishNotification(io??null,notice);
}

export const cancellationRequestKey=(value:unknown)=>value===undefined?randomUUID():operationKey(value);

export async function deliverCancellationEmail(db:Database.Database) {
  const now=Date.now(),claim=randomUUID();
  const job=db.transaction(()=>{
    const row=db.prepare(`SELECT m.auction_id,m.vendor_id,m.attempts,v.email FROM billing_cancellation_mail m
      JOIN vendors v ON v.id=m.vendor_id WHERE m.sent_at IS NULL AND m.next_attempt<=?
      ORDER BY m.next_attempt,m.auction_id,m.vendor_id LIMIT 1`).get(now) as
      {auction_id:string;vendor_id:string;attempts:number;email:string|null}|undefined;
    if (row) db.prepare('UPDATE billing_cancellation_mail SET claim=?,next_attempt=?,attempts=attempts+1 WHERE auction_id=? AND vendor_id=?')
      .run(claim,now+300_000,row.auction_id,row.vendor_id);
    return row;
  }).immediate();
  if (!job) return;
  const safeReference=job.auction_id.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const delivered=!job.email||isPlaceholderVendorEmail(job.email)||await sendEmail({to:job.email,subject:'NexTrade auction cancelled',
    html:'<p>Auction '+safeReference+' has been cancelled. You can review its status in the supplier portal.</p>'})
    .then(result=>result.success,()=>false);
  if (!db.open) return;
  const finished=Date.now();
  db.prepare('UPDATE billing_cancellation_mail SET sent_at=?,next_attempt=?,claim=NULL WHERE auction_id=? AND vendor_id=? AND claim=?')
    .run(delivered?finished:null,finished+Math.min(3_600_000,30_000*2**Math.min(job.attempts,7)),job.auction_id,job.vendor_id,claim);
}
