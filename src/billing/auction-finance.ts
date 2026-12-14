import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {companyFeeEligibility} from './fees.js';
import {auditPaymentAction,canManagePayment,paymentBalance,paymentNotices,paymentQuote,pendingPayment,PaymentError,revokeQuoteLinks,
  type PaymentActor} from './payments.js';
import {persistNotification} from '../notifications.js';

type Notice=ReturnType<typeof persistNotification>;
type Quote=ReturnType<typeof paymentQuote>;
type Policy={capacity:number;days:number|null;grace_minutes:number};
type Credit={id:string;obligation_id:string;organization_id:string;quote_revision:number;actor_id:string;requested_at:number;
  reason:string;capacity:number;due_at:number;grace_minutes:number;status:'approved'|'rejected'|'withdrawn'|null;deadline:number;decision_reason:string|null};
type Reservation={issue_id:string;ordinal:number;obligation_id:string;quote_revision:number};
type Launch={mechanism:'cash'|'credit'|'token';source:string;quote:Quote;authorizedAt:number};
type Auction={id:string;customer_org_id:string|null;status:string;scheduled_start:string;current_end:string};
const DAY=86_400_000;

export function financialPolicy(db:Database.Database,org:string) {
  return db.prepare(`SELECT coalesce(c.unpaid_auction_limit,p.unpaid_auction_limit) AS capacity,
    coalesce(c.pay_later_days,p.pay_later_days) AS days,coalesce(c.verification_grace_minutes,p.verification_grace_minutes) AS grace_minutes
    FROM billing_policy_defaults p LEFT JOIN billing_company_policies c ON c.organization_id=? WHERE p.singleton=1`).get(org) as Policy;
}

export function previewCreditDeadline(db:Database.Database,org:string,acceptedAt:number) {
  const policy=financialPolicy(db,org);
  const due=policy.days&&policy.days<=(8.64e15-acceptedAt)/DAY?acceptedAt+policy.days*DAY:null;
  return {capacity:policy.capacity,due_at:due,grace_minutes:policy.grace_minutes};
}

export function saveCreditSnapshot(db:Database.Database,id:string,revision:number,org:string,acceptedAt:number) {
  const plan=previewCreditDeadline(db,org,acceptedAt);
  db.prepare('INSERT INTO billing_credit_snapshots VALUES (?,?,?,?,?)')
    .run(id,revision,plan.capacity,plan.due_at,plan.grace_minutes);
}

const requests=`SELECT r.*,d.status,d.decided_at,d.reason AS decision_reason,coalesce((SELECT max(x.new_due)
  FROM billing_credit_extensions x WHERE x.request_id=r.id),r.due_at) AS deadline FROM billing_credit_requests r
  LEFT JOIN billing_credit_decisions d ON d.request_id=r.id`;

function creditFor(db:Database.Database,quote:Quote) {
  return db.prepare(`${requests} WHERE r.obligation_id=? AND r.quote_revision=? ORDER BY r.requested_at DESC,r.rowid DESC LIMIT 1`)
    .get(quote.id,quote.revision) as Credit|undefined;
}

export function approvedPaymentDeadline(db:Database.Database,quote:Quote) {
  const credit=creditFor(db,quote);
  return credit?.status==='approved'?credit.deadline:null;
}

function graceFor(db:Database.Database,credit:Credit,now:number) {
  if (now<credit.deadline) return 'outstanding';
  const first=db.prepare(`SELECT d.status FROM billing_payment_claims c LEFT JOIN billing_payment_decisions d ON d.claim_id=c.id
    WHERE c.obligation_id=? AND c.quote_revision=? AND c.submitted_at<?
      AND (d.status IS NULL OR d.status='rejected' OR EXISTS(SELECT 1 FROM billing_payment_reversals v WHERE v.claim_id=c.id))
    ORDER BY c.submitted_at,c.id LIMIT 1`).get(credit.obligation_id,credit.quote_revision,credit.deadline) as {status:string|null}|undefined;
  return first?.status===null&&now<credit.deadline+credit.grace_minutes*60_000?'grace':'overdue';
}

function correctedCashDebt(db:Database.Database,org:string) {
  return db.prepare(`SELECT DISTINCT l.obligation_id,l.quote_revision FROM billing_auction_launches l
    JOIN billing_payment_claims c ON c.obligation_id=l.obligation_id AND c.quote_revision=l.quote_revision
    JOIN billing_payment_reversals v ON v.claim_id=c.id
    WHERE l.organization_id=? AND l.mechanism='cash'`).all(org) as {obligation_id:string;quote_revision:number}[];
}

export function dashboardCreditPositions(db:Database.Database,organizations:string[]|null,
  payments:ReturnType<typeof import('./payments.js').billingPaymentPositions>,now:number) {
  const bindings={organizations:organizations===null?null:JSON.stringify(organizations)};
  const positions=new Map(payments.map(row=>[JSON.stringify([row.id,row.revision]),row]));
  const scope=(alias:string)=>`(@organizations IS NULL OR ${alias}.organization_id IN (SELECT value FROM json_each(@organizations)))`;
  const approved=db.prepare(`${requests} WHERE ${scope('r')} AND d.status='approved'`).all(bindings) as Credit[];
  const open=approved.flatMap(row=>{
    const position=positions.get(JSON.stringify([row.obligation_id,row.quote_revision]));
    return position?.open?[{...row,reference:position.reference,state:graceFor(db,row,now)}]:[];
  });
  const corrections=db.prepare(`SELECT DISTINCT l.organization_id,l.obligation_id,l.quote_revision FROM billing_auction_launches l
    JOIN billing_payment_claims c ON c.obligation_id=l.obligation_id AND c.quote_revision=l.quote_revision
    JOIN billing_payment_reversals v ON v.claim_id=c.id WHERE ${scope('l')} AND l.mechanism='cash'`).all(bindings) as
    {organization_id:string;obligation_id:string;quote_revision:number}[];
  const overdue=new Map<string,Set<string>>();
  function add(org:string,id:string) {
    const company=overdue.get(org)??new Set<string>();
    company.add(id);
    overdue.set(org,company);
  }
  for (const row of open) if (row.state==='overdue') add(row.organization_id,row.obligation_id);
  for (const row of corrections) {
    if ((positions.get(JSON.stringify([row.obligation_id,row.quote_revision]))?.open??0)>0) add(row.organization_id,row.obligation_id);
  }
  return {open,overdue};
}

export function companyCredit(db:Database.Database,org:string,now=Date.now()) {
  const approved=db.prepare(`${requests} WHERE r.organization_id=? AND d.status='approved'`).all(org) as Credit[];
  const open=approved.flatMap(row=>{
    const quote=paymentQuote(db,row.obligation_id,row.quote_revision,org);
    const {outstanding}=paymentBalance(db,quote);
    return outstanding===0?[]:[{...row,reference:quote.reference,outstanding,state:graceFor(db,row,now)}];
  });
  const due=new Set(open.filter(row=>row.state==='overdue').map(row=>row.obligation_id));
  for (const row of correctedCashDebt(db,org)) {
    const quote=paymentQuote(db,row.obligation_id,row.quote_revision,org);
    if (paymentBalance(db,quote).outstanding>0) due.add(quote.id);
  }
  const policy=financialPolicy(db,org);
  return {policy,used:open.length,available:Math.max(0,policy.capacity-open.length),open,overdue:[...due],
    grace:open.some(row=>row.state==='grace')};
}

export function assertNewCashCommitment(db:Database.Database,org:string,now=Date.now()) {
  if (companyCredit(db,org,now).overdue.length) throw new PaymentError('Settle overdue company obligations before making a new cash commitment.');
}

export function reservationFor(db:Database.Database,id:string) {
  return db.prepare('SELECT issue_id,ordinal,obligation_id,quote_revision FROM billing_active_reservations WHERE obligation_id=?').get(id) as Reservation|undefined;
}

export function assertClaimArrangement(db:Database.Database,quote:Quote) {
  if (reservationFor(db,quote.id)) throw new PaymentError('An auction token already covers this quotation.');
  const overdue=companyCredit(db,quote.organization_id).overdue;
  if (overdue.length&&!overdue.includes(quote.id))
    throw new PaymentError('Settle overdue company obligations before submitting another payment.');
}

export function latestAuctionQuote(db:Database.Database,auctionId:string) {
  const row=db.prepare(`SELECT b.id,max(x.quote_revision) AS revision FROM billing_obligations b
    JOIN auctions a ON a.id=b.auction_id AND a.customer_org_id=b.organization_id
    JOIN billing_quote_acceptances x ON x.obligation_id=b.id JOIN billing_quotation_banks bank
    ON bank.obligation_id=x.obligation_id AND bank.revision=x.quote_revision WHERE b.auction_id=? GROUP BY b.id`).get(auctionId) as
    {id:string;revision:number}|undefined;
  return row?paymentQuote(db,row.id,row.revision):undefined;
}

function financialReady(db:Database.Database,quote:Quote,now:number):Launch|{reason:string} {
  if (quote.quantity!==null||quote.current_revision!==quote.revision||quote.tender_status==='rejected'||quote.auction_status==='cancelled')
    return {reason:'A current accepted service quotation is required.'};
  if (paymentBalance(db,quote).outstanding===0) {
    const authorizedAt=Number(db.prepare(`SELECT max(d.decided_at) FROM billing_payment_decisions d
      JOIN billing_payment_claims c ON c.id=d.claim_id WHERE c.obligation_id=? AND c.quote_revision=?
      AND d.status='verified' AND d.cash_applied+d.tds_applied>0
      AND NOT EXISTS(SELECT 1 FROM billing_payment_reversals v WHERE v.claim_id=c.id)`).pluck().get(quote.id,quote.revision));
    return {mechanism:'cash',source:quote.id,quote,authorizedAt};
  }
  const token=reservationFor(db,quote.id);
  if (token&&token.quote_revision===quote.revision&&!db.prepare('SELECT 1 FROM billing_entitlement_invalidations WHERE issue_id=?').get(token.issue_id))
    return {mechanism:'token',source:token.issue_id+':'+token.ordinal,quote,authorizedAt:Number(db.prepare(
      'SELECT reserved_at FROM billing_active_reservations WHERE obligation_id=?').pluck().get(quote.id))};
  const credit=creditFor(db,quote);
  if (credit?.status!=='approved') return {reason:credit?.status===null?'The pay-later request is awaiting Admin approval.':'Verify full payment, obtain pay-later approval or reserve an eligible token.'};
  const creditState=graceFor(db,credit,now);
  if (creditState!=='outstanding') return {reason:creditState==='grace'?'Payment is under verification after the deadline.':'The payment deadline has passed.'};
  if (companyCredit(db,quote.organization_id,now).overdue.length) return {reason:'Settle overdue company obligations before starting another unpaid auction.'};
  return {mechanism:'credit',source:credit.id,quote,authorizedAt:Number(db.prepare(
    'SELECT decided_at FROM billing_credit_decisions WHERE request_id=?').pluck().get(credit.id))};
}

export function auctionFinance(db:Database.Database,auctionId:string,now=Date.now()) {
  const quote=latestAuctionQuote(db,auctionId);
  const result=quote?financialReady(db,quote,now):{reason:'A current accepted service quotation is required.'};
  const auction=db.prepare('SELECT status,scheduled_start,current_end FROM auctions WHERE id=?').get(auctionId) as Auction|undefined;
  const hold=db.prepare('SELECT schedule,reason FROM billing_auction_holds WHERE auction_id=?').get(auctionId) as
    {schedule:string;reason:string}|undefined;
  if (auction?.status==='scheduled') {
    const start=timestamp(auction.scheduled_start);
    if ((hold?.schedule===auction.scheduled_start&&(hold.reason==='missed'||now>=start))||
        ('authorizedAt' in result&&result.authorizedAt>start))
      return {reason:'The approved start was missed. Set a new future start before launch.'};
    if (now>=timestamp(auction.current_end)) return {reason:'The approved schedule has elapsed. Set a new future start.'};
  }
  return result;
}

export function releaseCompanyHoldsBeforeStart(db:Database.Database,org:string,now:number) {
  const notices:Notice[]=[];
  const auctions=db.prepare(`SELECT a.id FROM auctions a JOIN billing_auction_holds h ON h.auction_id=a.id
    WHERE a.customer_org_id=? AND a.status='scheduled' AND julianday(a.scheduled_start)>julianday(?)`)
    .pluck().all(org,new Date(now).toISOString()) as string[];
  for (const id of auctions) {
    const readiness=auctionFinance(db,id,now);
    if ('reason' in readiness) continue;
    const hold=db.prepare('SELECT schedule FROM billing_auction_holds WHERE auction_id=?').pluck().get(id);
    db.prepare('DELETE FROM billing_auction_holds WHERE auction_id=?').run(id);
    if (onceNotice(db,'hold-released:'+id+':'+String(hold),now))
      notices.push(...paymentNotices(db,readiness.quote,'Auction financially ready','The financial hold has cleared for the approved schedule.',true,true));
  }
  return notices;
}

export function mayUseOperationalInvitations(db:Database.Database,id:string) {
  const status=db.prepare('SELECT status FROM auctions WHERE id=?').pluck().get(id);
  return status==='live'||status==='extended'||status==='ended'||status==='cancelled'||
    status==='scheduled'&&!('reason' in auctionFinance(db,id));
}

function onceNotice(db:Database.Database,key:string,now:number) {
  return db.prepare('INSERT OR IGNORE INTO billing_financial_notices VALUES (?,?)').run(key,now).changes>0;
}

const timestamp=(value:string)=>Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(value)?value:value.replace(' ','T')+'Z');

/** The only production transition into live. Financial decisions and start share a write lock. */
export function startAuthorizedAuction(db:Database.Database,id:string,now=Date.now(),actorId?:string,manualReason?:string) {
  return db.transaction(()=>{
    const auction=db.prepare('SELECT id,customer_org_id,status,scheduled_start,current_end FROM auctions WHERE id=?').get(id) as Auction|undefined;
    const notices:Notice[]=[];
    if (!auction||auction.status!=='scheduled') return {started:false,notices,reason:'Only a scheduled auction can start.'};
    const start=timestamp(auction.scheduled_start),end=timestamp(auction.current_end);
    let readiness=auctionFinance(db,id,now);
    if (!Number.isFinite(start)||!Number.isFinite(end)||now>=end) readiness={reason:'The approved schedule has elapsed. Set a new future start.'};
    const hold=db.prepare('SELECT schedule,reason FROM billing_auction_holds WHERE auction_id=?').get(id) as {schedule:string;reason:string}|undefined;
    if ('reason' in readiness) {
      const missed=now>=start||hold?.reason==='missed'&&hold.schedule===auction.scheduled_start;
      const reason=missed?'missed':readiness.reason;
      if (!hold||hold.schedule!==auction.scheduled_start||hold.reason!==reason) {
        db.prepare(`INSERT INTO billing_auction_holds VALUES (?,?,?,?) ON CONFLICT(auction_id)
          DO UPDATE SET schedule=excluded.schedule,reason=excluded.reason,recorded_at=excluded.recorded_at`)
          .run(id,auction.scheduled_start,reason,now);
        const quote=latestAuctionQuote(db,id);
        if (onceNotice(db,'hold:'+id+':'+auction.scheduled_start+':'+reason,now)) {
          if (quote) notices.push(...paymentNotices(db,quote,'Auction on financial hold',missed?
            'The scheduled start was missed. Review payment and select a fresh schedule.':readiness.reason,true,true));
          else notices.push(persistNotification(db,{recipient_role:'admin',type:'billing_policy_changed',title:'Auction on financial hold',
            message:readiness.reason,reference_id:id,target_url:'/admin/auction-editor?id='+encodeURIComponent(id)}));
        }
      }
      return {started:false,notices,reason:readiness.reason};
    }
    if (hold) {
      db.prepare('DELETE FROM billing_auction_holds WHERE auction_id=?').run(id);
      if (onceNotice(db,'hold-released:'+id+':'+auction.scheduled_start,now))
        notices.push(...paymentNotices(db,readiness.quote,'Auction financially ready','The financial hold has cleared for the approved schedule.',true,true));
    }
    if (now<start) return {started:false,notices,reason:'The approved start time has not arrived.'};
    if (!db.prepare("UPDATE auctions SET status='live' WHERE id=? AND status='scheduled'").run(id).changes)
      return {started:false,notices,reason:'The auction state changed.'};
    db.prepare('INSERT INTO billing_auction_launches VALUES (?,?,?,?,?,?,?,?,?)').run(id,readiness.quote.id,readiness.quote.organization_id,
      readiness.quote.revision,readiness.mechanism,readiness.source,actorId??null,now,manualReason??null);
    notices.push(...paymentNotices(db,readiness.quote,readiness.mechanism==='token'?'Auction token consumed':'Auction financially authorized',
      'The auction started with its recorded financial arrangement.',false,true));
    return {started:true,notices,reason:null};
  }).immediate();
}

function requireService(quote:Quote) {
  if (quote.quantity!==null||quote.current_revision!==quote.revision||quote.tender_status==='rejected'||
      ['cancelled','live','extended','ended'].includes(quote.auction_status??''))
    throw new PaymentError('This quotation is unavailable for a new financial arrangement.');
}

function requireAuthority(db:Database.Database,quote:Quote,actor:PaymentActor) {
  if (!canManagePayment(db,quote,actor)) throw new PaymentError('Billing authority is required.',403);
}

function reasonText(value:unknown) {
  if (typeof value!=='string'||!value.trim()||value.trim().length>500) throw new PaymentError('Enter a reason of up to 500 characters.',400);
  return value.trim();
}

function requestId(value:unknown) {
  if (typeof value!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new PaymentError('Supply a valid operation reference.',400);
  return value;
}

export function requestCredit(db:Database.Database,actor:PaymentActor,id:string,revision:number,input:Record<string,unknown>,now=Date.now()) {
  const reason=reasonText(input.reason),op=requestId(input.operationId);
  if (actor.party!=='customer') throw new PaymentError('A customer billing representative must request pay-later.',403);
  return db.transaction(()=>{
    const quote=paymentQuote(db,id,revision,actor.org);
    requireAuthority(db,quote,actor);
    const prior=db.prepare('SELECT * FROM billing_credit_requests WHERE id=?').get(op) as Credit|undefined;
    if (prior) {
      if (prior.actor_id===actor.userId&&prior.obligation_id===id&&prior.quote_revision===revision&&prior.reason===reason&&prior.due_at===input.dueAt)
        return {id:op,notices:[] as Notice[]};
      throw new PaymentError('This operation reference is already in use.');
    }
    requireService(quote);
    const existing=creditFor(db,quote);
    if (existing?.status===null||existing?.status==='approved'||reservationFor(db,id)||paymentBalance(db,quote).outstanding===0)
      throw new PaymentError('There is already a payment or arrangement for this quotation.');
    const preview=creditPreview(db,quote);
    const eligibility=companyCredit(db,actor.org,now);
    const fee=companyFeeEligibility(db,actor.org,now);
    if (!preview.due_at||!preview.capacity||preview.due_at<=now||input.dueAt!==preview.due_at||!eligibility.available||
      eligibility.overdue.length||eligibility.grace||!fee.cashAndCreditAvailable) throw new PaymentError('Pay-later is unavailable. Review the current deadline and company limits.');
    db.prepare('INSERT INTO billing_credit_requests VALUES (?,?,?,?,?,?,?,?,?,?)').run(op,id,actor.org,revision,actor.userId,now,reason,
      preview.capacity,preview.due_at,preview.grace_minutes);
    auditPaymentAction(db,quote,actor.userId,'credit_requested','pending',reason,op);
    return {id:op,notices:[...fee.notices,...paymentNotices(db,quote,'Pay-later request submitted','The requested arrangement is awaiting Admin approval.',true,true)]};
  }).immediate();
}

function creditPreview(db:Database.Database,quote:Quote) {
  const stored=db.prepare('SELECT capacity,due_at,grace_minutes FROM billing_credit_snapshots WHERE obligation_id=? AND quote_revision=?')
    .get(quote.id,quote.revision) as ReturnType<typeof previewCreditDeadline>|undefined;
  if (stored) return stored;
  const accepted=db.prepare('SELECT accepted_at FROM billing_quote_acceptances WHERE obligation_id=? AND quote_revision=?')
    .pluck().get(quote.id,quote.revision) as string;
  return previewCreditDeadline(db,quote.organization_id,Date.parse(accepted));
}

export function decideCredit(db:Database.Database,actor:PaymentActor,id:string,input:Record<string,unknown>,now=Date.now()) {
  const reason=reasonText(input.reason),operation=requestId(input.operationId);
  const action=input.action;
  if (action!=='approved'&&action!=='rejected'&&action!=='withdrawn'&&action!=='extend') throw new PaymentError('Choose a valid decision.',400);
  if (actor.party!=='admin'&&action!=='withdrawn') throw new PaymentError('Admin approval is required.',403);
  return db.transaction(()=>{
    const credit=db.prepare(`${requests} WHERE r.id=?`).get(id) as Credit|undefined;
    if (!credit) throw new PaymentError('Pay-later request unavailable.',404);
    const quote=paymentQuote(db,credit.obligation_id,credit.quote_revision,actor.party==='customer'?actor.org:undefined);
    requireAuthority(db,quote,actor);
    const replay=db.prepare(`SELECT actor_id,action,reason,obligation_id FROM billing_audit_events
      WHERE organization_id=? AND operation_id=?`).get(credit.organization_id,operation) as
      {actor_id:string;action:string;reason:string;obligation_id:string}|undefined;
    if (replay) {
      const matches=action==='extend'?db.prepare(`SELECT 1 FROM billing_credit_extensions
        WHERE id=? AND request_id=? AND prior_due=? AND new_due=?`).get(operation,id,input.previousDeadline,
        typeof input.deadline==='string'?Date.parse(input.deadline):null):
        db.prepare('SELECT 1 FROM billing_credit_decisions WHERE operation_id=? AND request_id=? AND actor_id=? AND status=? AND reason=?')
          .get(operation,id,actor.userId,action,reason);
      if (matches&&replay.actor_id===actor.userId&&replay.action==='credit_'+action&&replay.reason===reason&&replay.obligation_id===quote.id)
        return {notices:[] as Notice[]};
      throw new PaymentError('This operation reference is already in use.');
    }
    const notices:Notice[]=[];
    if (action==='extend') {
      const due=typeof input.deadline==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(input.deadline)?Date.parse(input.deadline):NaN;
      if (credit.status!=='approved'||!Number.isFinite(due)||due<=Math.max(now,credit.deadline)||input.previousDeadline!==credit.deadline||
          paymentBalance(db,quote).outstanding===0) throw new PaymentError('A new later deadline for an open approval is required.');
      db.prepare('INSERT INTO billing_credit_extensions VALUES (?,?,?,?,?,?,?)').run(operation,id,actor.userId,credit.deadline,due,reason,now);
    } else {
      if (credit.status!==null) throw new PaymentError('The request already has a decision.');
      if (action==='approved') {
        requireService(quote);
        const summary=companyCredit(db,credit.organization_id,now),fee=companyFeeEligibility(db,credit.organization_id,now);
        if (!summary.available||summary.overdue.length||summary.grace||credit.deadline<=now||!fee.cashAndCreditAvailable||
            reservationFor(db,quote.id)||paymentBalance(db,quote).outstanding===0) throw new PaymentError('Company policy no longer permits this approval.');
        notices.push(...fee.notices);
      }
      db.prepare('INSERT INTO billing_credit_decisions VALUES (?,?,?,?,?,?)').run(id,actor.userId,action,now,reason,operation);
    }
    auditPaymentAction(db,quote,actor.userId,'credit_'+action,action,reason,operation);
    notices.push(...releaseCompanyHoldsBeforeStart(db,quote.organization_id,now));
    notices.push(...paymentNotices(db,quote,action==='extend'?'Pay-later deadline extended':'Pay-later request '+action,reason,false,true));
    return {notices};
  }).immediate();
}

export function reserveAuctionToken(db:Database.Database,actor:PaymentActor,id:string,revision:number,input:Record<string,unknown>,now=Date.now()) {
  const op=requestId(input.operationId);
  if (actor.party!=='customer') throw new PaymentError('A customer billing representative must reserve a token.',403);
  const issueId=input.issueId;
  if (typeof issueId!=='string') throw new PaymentError('Choose an available token purchase.',400);
  return db.transaction(()=>{
    const quote=paymentQuote(db,id,revision,actor.org);
    requireAuthority(db,quote,actor);
    requireService(quote);
    const existing=reservationFor(db,id);
    if (existing?.issue_id===issueId&&existing.quote_revision===revision) return {notices:[] as Notice[]};
    const credit=creditFor(db,quote),balance=paymentBalance(db,quote);
    if (existing||credit?.status==='approved'||credit?.status===null||pendingPayment(db,quote)||balance.outstanding!==balance.due||
      companyCredit(db,actor.org,now).overdue.length) throw new PaymentError('The quotation is restricted or already has a financial arrangement.');
    const issue=db.prepare(`SELECT quantity FROM billing_entitlements e WHERE e.id=? AND e.organization_id=?
      AND NOT EXISTS(SELECT 1 FROM billing_entitlement_invalidations i WHERE i.issue_id=e.id)`).get(issueId,actor.org) as {quantity:number}|undefined;
    if (!issue) throw new PaymentError('Token purchase unavailable.',404);
    let ordinal=1;
    for (const item of db.prepare(`SELECT ordinal FROM billing_active_reservations WHERE issue_id=?
      UNION SELECT ordinal FROM billing_blocked_entitlements WHERE issue_id=? ORDER BY ordinal`).pluck().iterate(issueId,issueId) as Iterable<number>) {
      if (item!==ordinal) break;
      ordinal++;
    }
    if (ordinal>issue.quantity) throw new PaymentError('No token is available from this purchase.');
    db.prepare(`INSERT INTO billing_entitlement_reservations(issue_id,ordinal,obligation_id,organization_id,quote_revision,actor_id,reserved_at)
      VALUES (?,?,?,?,?,?,?)`).run(issueId,ordinal,id,actor.org,revision,actor.userId,now);
    revokeQuoteLinks(db,quote,'token reserved',now);
    auditPaymentAction(db,quote,actor.userId,'token_reserved','reserved',issueId+':'+ordinal,op);
    return {notices:[...releaseCompanyHoldsBeforeStart(db,quote.organization_id,now),
      ...paymentNotices(db,quote,'Auction token reserved','A verified token has been reserved for the named quotation.',true,true)]};
  }).immediate();
}

function feeSuspended(db:Database.Database,org:string) {
  return Boolean(db.prepare(`SELECT 1 FROM billing_fee_cycles c JOIN billing_fee_events e
    ON e.organization_id=c.organization_id AND e.action='suspend' AND e.recorded_at>c.started_at AND e.agreement_revision=c.agreement_revision
    WHERE c.organization_id=? AND c.started_at=(SELECT max(x.started_at) FROM billing_fee_cycles x WHERE x.organization_id=c.organization_id)`).get(org));
}

export function companyPayLaterOverview(db:Database.Database,org:string) {
  const credit=companyCredit(db,org);
  const enabled=credit.policy.capacity>0&&Boolean(credit.policy.days);
  const state=credit.overdue.length?'overdue':!enabled?'disabled':credit.grace?'grace':feeSuspended(db,org)?'suspended':
    !credit.available?'exhausted':'enabled';
  return {...credit,state};
}

export function financialQuoteView(db:Database.Database,actor:PaymentActor,id:string,revision:number) {
  const quote=paymentQuote(db,id,revision,actor.party==='customer'?actor.org:undefined);
  const credit=creditFor(db,quote);
  const company=companyCredit(db,quote.organization_id);
  const token=reservationFor(db,id);
  const balance=paymentBalance(db,quote);
  const launch=quote.procurement?db.prepare('SELECT mechanism,source_id,started_at FROM billing_auction_launches WHERE obligation_id=?').get(id):null;
  const state=quote.auction_id?auctionFinance(db,quote.auction_id):financialReady(db,quote,Date.now());
  const editable=quote.quantity===null&&quote.current_revision===revision&&
    !['live','extended','ended','cancelled'].includes(quote.auction_status??'')&&quote.tender_status!=='rejected';
  const plan=creditPreview(db,quote);
  const noCommitment=!token&&(!credit||credit.status==='rejected'||credit.status==='withdrawn');
  const canManage=canManagePayment(db,quote,actor);
  const issues=editable&&canManage&&actor.party==='customer'?db.prepare(`SELECT e.id,r.reference,
    e.quantity-(SELECT count(*) FROM billing_active_reservations t WHERE t.issue_id=e.id)
      -(SELECT count(*) FROM billing_blocked_entitlements t WHERE t.issue_id=e.id) AS available
    FROM billing_entitlements e JOIN billing_quotation_references r ON r.obligation_id=e.obligation_id
    WHERE e.organization_id=? AND NOT EXISTS(SELECT 1 FROM billing_entitlement_invalidations i WHERE i.issue_id=e.id)
    AND available>0 ORDER BY e.issued_at,e.id`).all(quote.organization_id):[];
  const suspended=feeSuspended(db,quote.organization_id);
  const canRequest=editable&&noCommitment&&balance.outstanding>0&&Boolean(plan.due_at&&plan.due_at>Date.now()&&plan.capacity&&company.available)&&
    !company.overdue.length&&!company.grace&&!suspended;
  const requestBlocker=canRequest?null:!canManage?'Only the assigned employee or an authorized billing contact can request pay-later.':
    company.overdue.length?'Settle overdue payments to request new pay-later credit.':
    !editable?'This quotation is closed to new arrangements.':!noCommitment?'A financial arrangement already exists.':
    !balance.outstanding?'Payment is already settled.':!plan.capacity||!plan.due_at||!company.policy.capacity||!company.policy.days?
    'Pay-later is not enabled for this quotation.':plan.due_at<=Date.now()?'The pay-later deadline for this quotation has passed.':
    company.grace?'New approvals are paused while an overdue transfer is being verified.':
    !company.available?'The company has used all its pay-later slots.':suspended?'New pay-later commitments are suspended.':null;
  return {quote,balance,credit,token,launch,plan,canManage,company:{...company,open:company.open.slice(0,20)},suspended,
    issues,canPay:!token&&balance.outstanding>0&&(!company.overdue.length||company.overdue.includes(id)),
    ready:'mechanism' in state?state.mechanism:null,reason:'reason' in state?state.reason:null,
    canRequest,requestBlocker,
    canReserve:editable&&noCommitment&&balance.outstanding===balance.due&&!pendingPayment(db,quote)&&!company.overdue.length};
}

export function listCreditRequests(db:Database.Database,actor:PaymentActor,org:string|null,q:string,page:number,status:string) {
  const company=actor.party==='customer'?actor.org:org;
  const rows=db.prepare(`SELECT r.*,o.name AS company,ref.reference,q.fee_paise,b.auction_id,b.tender_id,
      coalesce(b.auction_id,t.request_number) AS procurement
    FROM (${requests}) r JOIN organizations o ON o.id=r.organization_id
    JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id
    JOIN billing_quote_versions q ON q.obligation_id=r.obligation_id AND q.revision=r.quote_revision
    JOIN billing_obligations b ON b.id=r.obligation_id
    LEFT JOIN tender_requests t ON t.id=b.tender_id
    WHERE (? IS NULL OR r.organization_id=?) AND (?='' OR coalesce(r.status,'pending')=?)
      AND instr(lower(o.name||' '||o.id||' '||ref.reference||' '||coalesce(b.auction_id,t.request_number,'')),?)>0
    ORDER BY r.requested_at DESC,r.id LIMIT 21 OFFSET ?`)
    .all(company,company,status,status,q.toLowerCase(),page*20) as (Credit&{procurement:string|null})[];
  const summary=company?companyPayLaterOverview(db,company):null;
  const identity=company?db.prepare('SELECT id,name,email FROM organizations WHERE id=?').get(company):null;
  const overduePayments=summary?.overdue.slice(0,20).map(id=>db.prepare(`SELECT b.id,r.reference,max(x.quote_revision) AS revision
    FROM billing_obligations b JOIN billing_quotation_references r ON r.obligation_id=b.id
    JOIN billing_quote_acceptances x ON x.obligation_id=b.id WHERE b.id=? AND b.organization_id=? GROUP BY b.id`).get(id,company));
  const capacities=new Map<string,{used:number;limit:number}>();
  return {rows:rows.slice(0,20).map(row=>{
    if (!capacities.has(row.organization_id)) {
      const credit=summary??companyCredit(db,row.organization_id);
      capacities.set(row.organization_id,{used:credit.used,limit:credit.policy.capacity});
    }
    return {...row,currentCapacity:capacities.get(row.organization_id)};
  }),more:rows.length>20,identity,overduePayments,summary:summary?{...summary,open:summary.open.slice(0,20)}:null};
}

export function eligibleCreditQuotations(db:Database.Database,actor:Extract<PaymentActor,{party:'customer'}>,page:number) {
  const overview=companyPayLaterOverview(db,actor.org);
  const rows:{id:string;reference:string;procurement:string|null;deadline:number|null}[]=[];
  if (overview.state!=='enabled') return {rows,more:false};
  const candidates=db.prepare(`SELECT b.id,max(a.quote_revision) AS revision FROM billing_obligations b
    JOIN billing_quote_acceptances a ON a.obligation_id=b.id
    WHERE b.organization_id=? AND (b.auction_id IS NOT NULL OR b.tender_id IS NOT NULL)
    GROUP BY b.id ORDER BY max(a.accepted_at) DESC,b.id`).all(actor.org) as {id:string;revision:number}[];
  let skip=page*20;
  for (const candidate of candidates) {
    const view=financialQuoteView(db,actor,candidate.id,candidate.revision);
    if (!view.canManage||!view.canRequest) continue;
    if (skip>0) {skip--;continue;}
    rows.push({id:candidate.id,reference:view.quote.reference,procurement:view.quote.procurement,deadline:view.plan.due_at});
    if (rows.length===21) break;
  }
  return {rows:rows.slice(0,20),more:rows.length>20};
}

export function publishCreditLifecycle(db:Database.Database,now=Date.now()) {
  const orgs=db.prepare(`SELECT DISTINCT r.organization_id FROM billing_credit_requests r
    JOIN billing_credit_decisions d ON d.request_id=r.id WHERE d.status='approved'`).pluck().all() as string[];
  return db.transaction(()=>{
    const notices:Notice[]=[];
    const offsets=(JSON.parse(String(db.prepare('SELECT reminder_days_json FROM billing_policy_defaults WHERE singleton=1').pluck().get())) as number[])
      .sort((a,b)=>a-b);
    for (const org of orgs) for (const row of companyCredit(db,org,now).open) {
      const offset=offsets.find(days=>row.deadline-now<=days*DAY);
      const event=row.state!=='outstanding'?row.state:offset===undefined?null:`due within ${offset} day(s)`;
      if (event&&onceNotice(db,`credit:${row.id}:${row.deadline}:${event}`,now)) notices.push(...paymentNotices(db,
        paymentQuote(db,row.obligation_id,row.quote_revision,org),'Pay-later payment '+event,'Review the outstanding balance and deadline in Billing.',true,true));
      if (row.state==='overdue'&&onceNotice(db,`credit-restriction:${row.id}:${row.deadline}`,now)) notices.push(persistNotification(db,{
        recipient_role:'customer',recipient_org_id:org,emailRecipients:true,type:'billing_policy_changed',
        title:'Company billing restriction',message:'A company payment deadline passed. Review outstanding obligations in Billing.',
        target_url:'/customer/billing/pay-later',reference_id:row.obligation_id}));
    }
    return notices;
  }).immediate();
}
