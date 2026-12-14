import {createHash,randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {persistNotification} from '../notifications.js';
import {effectiveBillingContacts} from './billing-contacts.js';
import {cancellationOutcome,cancellationView,operationKey,requiredReason} from './cancellations.js';
import {parseRupees} from './money.js';
import {canManagePayment,date,entitlementFunding,normalizePaymentReference,PaymentError,paymentQuote,type PaymentActor} from './payments.js';
import {performProtectedAction} from './security-pin.js';
import {issueDocumentNumber} from './document-numbers.js';

type RefundStatus='requested'|'approved'|'processing'|'completed'|'rejected'|'withdrawn';
type Refund={id:string;organization_id:string;obligation_id:string;quote_revision:number;auction_id:string|null;issue_id:string|null;
  ordinal:number|null;requested_by:string;requested_at:number;reason:string;cash_paise:number;tds_paise:number;
  status:RefundStatus;decision_reason:string;transfer_date:string|null;bank_reference:string|null;company:string;reference:string;
  funding_json:string;origin:string|null;refund_reference:string|null};
type Notice=ReturnType<typeof persistNotification>;
const labels:Record<RefundStatus,string>={requested:'Refund requested',approved:'Refund approved',processing:'Refund processing',
  completed:'Refund completed',rejected:'Refund rejected',withdrawn:'Refund withdrawn'};
const refundSelect=`SELECT r.*,o.name AS company,q.reference,l.bank_reference,n.reference AS refund_reference,
  (SELECT origin FROM billing_entitlements e WHERE e.id=r.issue_id) AS origin FROM billing_refund_status r
  JOIN organizations o ON o.id=r.organization_id JOIN billing_quotation_references q ON q.obligation_id=r.obligation_id
  LEFT JOIN billing_ledger_entries l ON l.id=r.ledger_id
  LEFT JOIN billing_document_numbers n ON n.series='NTA-RF' AND n.record_id=r.id`;

function findRefund(db:Database.Database,id:string,actor:PaymentActor) {
  const org=actor.party==='customer'?actor.org:null;
  const row=db.prepare(refundSelect+' WHERE r.id=? AND (? IS NULL OR r.organization_id=?)').get(id,org,org) as Refund|undefined;
  if (!row) throw new PaymentError('Refund unavailable.',404);
  return row;
}

function quoteFor(db:Database.Database,row:Refund) {
  return paymentQuote(db,row.obligation_id,row.quote_revision,row.organization_id);
}

type Funding={receipt:string;cashPaise:number;tdsPaise:number};
function auctionFunding(db:Database.Database,obligation:string,revision:number) {
  return db.prepare(`SELECT d.receipt_number AS receipt,d.cash_applied AS cashPaise,d.tds_applied AS tdsPaise
    FROM billing_payment_claims c JOIN billing_payment_decisions d ON d.claim_id=c.id AND d.status='verified'
    WHERE c.obligation_id=? AND c.quote_revision=? AND (d.cash_applied>0 OR d.tds_applied>0)
    AND NOT EXISTS(SELECT 1 FROM billing_payment_reversals x WHERE x.claim_id=c.id) ORDER BY d.decided_at,c.id`)
    .all(obligation,revision) as Funding[];
}

function digest(data:unknown[]) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function replay(db:Database.Database,key:string,hash:string) {
  const prior=db.prepare('SELECT refund_id,operation_digest FROM billing_refund_events WHERE operation_id=?').get(key) as
    {refund_id:string;operation_digest:string}|undefined;
  if (prior&&prior.operation_digest!==hash) throw new PaymentError('This operation reference is already in use.');
  return prior?.refund_id;
}

function refundNotice(db:Database.Database,row:Refund,status:RefundStatus):Notice[] {
  const quote=quoteFor(db,row);
  const recipients=new Set(effectiveBillingContacts(db,row.organization_id).map(contact=>contact.id));
  if (quote.assignee) recipients.add(quote.assignee);
  const title=labels[status],message='Review the refund record for '+row.reference+'.';
  const target=(party:string)=>'/'+party+'/billing/refunds?refund='+encodeURIComponent(row.id);
  const notices=[persistNotification(db,{recipient_role:'admin',title,message,type:'billing_policy_changed',reference_id:row.id,target_url:target('admin')})];
  if (recipients.size) notices.push(persistNotification(db,{recipient_role:'customer',recipient_org_id:row.organization_id,recipient_user_ids:[...recipients],
    title,message,type:'billing_policy_changed',reference_id:row.id,target_url:target('customer'),emailRecipients:true}));
  return notices;
}

export function issueCancellationPass(db:Database.Database,auction:string,actor:PaymentActor,input:Record<string,unknown>,now=Date.now()) {
  if (actor.party!=='customer') throw new PaymentError('A customer billing representative must select the relief option.',403);
  const key=operationKey(input.operationId);
  return db.transaction(()=>{
    const outcome=cancellationView(db,auction,actor,now).outcome;
    const existing=db.prepare('SELECT id,auction_id,authorized_by FROM billing_auction_passes WHERE operation_id=?')
      .get(key) as {id:string;auction_id:string;authorized_by:string}|undefined;
    if (existing&&existing.auction_id===auction&&existing.authorized_by===actor.userId) return {id:existing.id,notices:[] as Notice[]};
    if (existing||!outcome?.canChoosePass) throw new PaymentError('This cancellation cannot issue an Auction Pass.');
    const quote=paymentQuote(db,outcome.cancellation.obligation_id!,outcome.cancellation.quote_revision!,actor.org);
    const id=randomUUID();
    db.prepare(`INSERT INTO billing_auction_passes(id,auction_id,obligation_id,organization_id,quote_revision,unit_paise,authorized_by,issued_at,operation_id)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id,auction,quote.id,actor.org,quote.revision,quote.fee_paise,actor.userId,now,key);
    const notices=effectiveBillingContacts(db,actor.org).map(contact=>contact.id);
    if (quote.assignee&&!notices.includes(quote.assignee)) notices.push(quote.assignee);
    const event=persistNotification(db,{recipient_role:'customer',recipient_org_id:actor.org,recipient_user_ids:notices,
      type:'billing_policy_changed',title:'Auction Pass issued',message:'The cancellation choice was recorded. The pass covers one auction.',
      reference_id:id,target_url:'/customer/billing/tokens',emailRecipients:true});
    return {id,notices:[event]};
  }).immediate();
}

export function requestRefund(db:Database.Database,actor:PaymentActor,input:Record<string,unknown>,now=Date.now()) {
  if (actor.party!=='customer') throw new PaymentError('A customer billing representative must request the refund.',403);
  const auction=typeof input.auctionId==='string'?input.auctionId:null;
  const issue=typeof input.issueId==='string'?input.issueId:null;
  const ordinal=typeof input.ordinal==='number'?input.ordinal:0;
  if ((!auction===!issue)||(issue&&(!Number.isSafeInteger(ordinal)||ordinal<1))) throw new PaymentError('Select one eligible auction or token.',400);
  const key=operationKey(input.operationId),reason=requiredReason(input.reason);
  const hash=digest([actor.userId,actor.org,auction,issue,ordinal,reason]);
  return db.transaction(()=>{
    const prior=replay(db,key,hash);
    if (prior) return {id:prior,notices:[] as Notice[]};
    let obligation:string,revision:number,funding:Funding[];
    if (auction) {
      const outcome=cancellationView(db,auction,actor,now).outcome;
      if (!outcome?.canRequestRefund) throw new PaymentError('The cancellation does not have available refundable cash.');
      obligation=outcome.cancellation.obligation_id!;
      revision=outcome.cancellation.quote_revision!;
      funding=auctionFunding(db,obligation,revision);
    } else {
      const allocation=entitlementFunding(db,actor,issue!,ordinal);
      if (!allocation.canRequestRefund) throw new PaymentError('This token is unavailable for an exceptional refund.');
      const source=db.prepare('SELECT obligation_id,quote_revision FROM billing_entitlements WHERE id=? AND organization_id=?')
        .get(issue,actor.org) as {obligation_id:string;quote_revision:number};
      obligation=source.obligation_id;
      revision=source.quote_revision;
      funding=allocation.funding;
    }
    const cash=funding.reduce((sum,item)=>sum+item.cashPaise,0);
    const tds=funding.reduce((sum,item)=>sum+item.tdsPaise,0);
    const id=randomUUID();
    db.prepare(`INSERT INTO billing_refunds(id,organization_id,obligation_id,quote_revision,auction_id,issue_id,ordinal,requested_by,requested_at,reason,cash_paise,tds_paise,funding_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,actor.org,obligation,revision,auction,issue,issue?ordinal:null,actor.userId,now,reason,cash,tds,JSON.stringify(funding));
    issueDocumentNumber(db,'NTA-RF',id,now);
    db.prepare(`INSERT INTO billing_refund_events(refund_id,status,actor_id,occurred_at,reason,operation_id,operation_digest)
      VALUES (?,'requested',?,?,?,?,?)`).run(id,actor.userId,now,reason,key,hash);
    return {id,notices:refundNotice(db,findRefund(db,id,actor),'requested')};
  }).immediate();
}

export function readRefund(db:Database.Database,id:string,actor:PaymentActor) {
  const row=findRefund(db,id,actor);
  const quote=quoteFor(db,row);
  const history=db.prepare(`SELECT e.id,e.status,e.occurred_at,e.reason,u.full_name AS actor FROM billing_refund_events e
    JOIN platform_users u ON u.id=e.actor_id WHERE e.refund_id=? ORDER BY e.id`).all(id);
  return {row,history,canWithdraw:actor.party==='customer'&&canManagePayment(db,quote,actor)&&['requested','approved'].includes(row.status)};
}

export function refundDocument(db:Database.Database,id:string,actor:PaymentActor,eventId?:number) {
  const row=findRefund(db,id,actor);
  const event=db.prepare(`SELECT e.id,e.status,e.occurred_at,e.reason,e.transfer_date,l.bank_reference FROM billing_refund_events e
    LEFT JOIN billing_ledger_entries l ON l.id=e.ledger_id WHERE e.refund_id=? AND (? IS NULL OR e.id=?) ORDER BY e.id DESC LIMIT 1`)
    .get(id,eventId??null,eventId??null) as {id:number;status:RefundStatus;occurred_at:number;reason:string;
      transfer_date:string|null;bank_reference:string|null}|undefined;
  if (!event) throw new PaymentError('Refund document unavailable.',404);
  const funding=JSON.parse(row.funding_json) as Funding[];
  return {row,event,funding};
}

export function listRefunds(db:Database.Database,actor:PaymentActor,company:string|null,status:string,search:string,page:number) {
  const org=actor.party==='customer'?actor.org:company;
  const rows=db.prepare(refundSelect+` WHERE (@org IS NULL OR r.organization_id=@org)
    AND (@status='' OR r.status=@status OR (@status='open' AND r.status IN ('requested','approved','processing')))
    AND instr(lower(o.name||' '||q.reference||' '||r.id||' '||coalesce(n.reference,'')||' '||coalesce(l.bank_reference,'')),@q)>0
    ORDER BY r.requested_at DESC,r.id LIMIT 21 OFFSET @offset`).all({org,status,q:search.toLowerCase(),offset:page*20}) as Refund[];
  return {rows:rows.slice(0,20),more:rows.length>20};
}

export function refundCompanies(db:Database.Database,search:string,page:number,company:string|null=null) {
  const rows=db.prepare(`SELECT o.id,o.name,o.email,
      count(CASE WHEN r.status='requested' THEN 1 END) AS pending,
      count(CASE WHEN r.status='approved' THEN 1 END) AS approved,
      count(CASE WHEN r.status='processing' THEN 1 END) AS processing,
      count(CASE WHEN r.status='completed' THEN 1 END) AS completed,
      count(CASE WHEN r.status='rejected' THEN 1 END) AS rejected,
      count(CASE WHEN r.status='withdrawn' THEN 1 END) AS withdrawn
    FROM organizations o LEFT JOIN billing_refund_status r ON r.organization_id=o.id
    WHERE (@company IS NULL OR o.id=@company) AND instr(lower(o.name||' '||o.id||' '||coalesce(o.email,'')),@q)>0
    GROUP BY o.id ORDER BY o.name COLLATE NOCASE,o.id LIMIT 21 OFFSET @offset`)
    .all({company,q:search.toLowerCase(),offset:page*20});
  return {rows:rows.slice(0,20),more:rows.length>20};
}

export function decideRefund(db:Database.Database,id:string,actor:PaymentActor,input:Record<string,unknown>,now=Date.now()) {
  const status=input.status;
  if (status!=='approved'&&status!=='rejected'&&status!=='processing'&&status!=='completed'&&status!=='withdrawn')
    throw new PaymentError('Choose a refund action.',400);
  if ((actor.party==='customer')!==(status==='withdrawn')) throw new PaymentError('This refund action is unavailable.',403);
  const key=operationKey(input.operationId),reason=requiredReason(input.reason);
  let reference:string|null=null,transferDate:string|null=null,amount:number|null=null;
  const reconciledNoTransfer=status==='rejected'&&input.confirmNoTransfer===true;
  if (status==='completed') {
    reference=normalizePaymentReference(input.reference);
    transferDate=date(input.transferDate);
    try {amount=parseRupees(input.amount,{positive:true});}
    catch {throw new PaymentError('Enter the actual outgoing amount in INR.',400);}
  }
  const hash=digest([id,actor.userId,status,reason,reference,transferDate,amount,reconciledNoTransfer]);
  const mutate=()=>{
    const row=findRefund(db,id,actor);
    if (actor.party==='customer'&&!canManagePayment(db,quoteFor(db,row),actor))
      throw new PaymentError('Only an authorized billing representative may withdraw this request.',403);
    const prior=replay(db,key,hash);
    if (prior===id) return {id,notices:[] as Notice[]};
    const allowed=row.status==='requested'?['approved','rejected','withdrawn']:
      row.status==='approved'?['processing','completed','rejected','withdrawn']:
      row.status==='processing'?(reconciledNoTransfer?['rejected']:['completed']):[];
    if (reconciledNoTransfer&&row.status!=='processing') throw new PaymentError('Only a processing transfer can use bank reconciliation.');
    if (!allowed.includes(status)) throw new PaymentError('The refund has changed or the transfer already needs reconciliation.');
    let ledger:string|null=null;
    if (status==='completed') {
      if (amount!==row.cash_paise) throw new PaymentError('Actual transfer must match the approved refundable cash. Reconcile any discrepancy before completion.',400);
      if (db.prepare("SELECT 1 FROM billing_ledger_entries WHERE kind IN ('refund_paid','excess_returned') AND bank_reference=?").get(reference))
        throw new PaymentError('This outgoing reference is already recorded.');
      ledger=randomUUID();
      db.prepare(`INSERT INTO billing_ledger_entries(id,obligation_id,organization_id,quote_revision,kind,amount_paise,bank_reference,recorded_by,recorded_at)
        VALUES (?,?,?,?,'refund_paid',?,?,?,?)`).run(ledger,row.obligation_id,row.organization_id,row.quote_revision,amount,reference,actor.userId,new Date(now).toISOString());
    }
    db.prepare(`INSERT INTO billing_refund_events(refund_id,status,actor_id,occurred_at,reason,operation_id,operation_digest,transfer_date,ledger_id)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(id,status,actor.userId,now,reason,key,hash,transferDate,ledger);
    return {id,notices:refundNotice(db,row,status)};
  };
  if (status==='completed') return performProtectedAction(db,actor.userId,'refund_complete',id+':'+hash,key,input.pin,mutate,now);
  if (reconciledNoTransfer) return performProtectedAction(db,actor.userId,'refund_no_transfer',id+':'+hash,key,input.pin,mutate,now);
  return db.transaction(mutate).immediate();
}
