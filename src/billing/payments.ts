import {createHash,randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {persistNotification} from '../notifications.js';
import {effectiveBillingContacts} from './billing-contacts.js';
import {MAX_PAISE,parseRupees} from './money.js';
import {performProtectedAction} from './security-pin.js';
import {settingVersion} from './settings-history.js';
import {assertClaimArrangement,releaseCompanyHoldsBeforeStart,reservationFor} from './auction-finance.js';
import {issueDocumentNumber} from './document-numbers.js';

export class PaymentError extends Error {
  constructor(message:string,readonly status=409) {super(message);}
}
export type PaymentActor={party:'admin';userId:string}|{party:'customer';userId:string;org:string};
export type FinanceCapability={digest:string;organization_id:string;obligation_id:string;quote_revision:number;bank_version:number};
type Quote={id:string;organization_id:string;revision:number;reference:string;company:string;assignee:string|null;
  title:string|null;procurement:string|null;fee_paise:number;quantity:number|null;original_bank:number;
  current_revision:number;auction_status:string|null;tender_status:string|null;auction_id:string|null;tender_id:string|null;
  token_covered:number;cancel_eligible:number|null};
type Notice=ReturnType<typeof persistNotification>;
type Claim={id:string;obligation_id:string;organization_id:string;quote_revision:number;reference:string;reported_paise:number;
  transfer_date:string;method:string;finance_email:string|null;bank_version:number;submitted_at:number;closed_at:number|null;
  finance_digest:string|null;submitted_by:string|null;operation_id:string};
type Decision={claim_id:string;status:'verified'|'rejected';actor_id:string;decided_at:number;reason:string;
  verified_date:string|null;bank_version:number|null;receipt_number:string|null;cash_entry:string|null;tds_entry:string|null;
  tds_evidence:string|null;cash_applied:number;tds_applied:number;excess:number;remaining:number;operation_digest:string;operation_id:string};

const quoteScope=`FROM billing_quote_acceptances x
  JOIN billing_quote_versions q ON q.obligation_id=x.obligation_id AND q.revision=x.quote_revision
  JOIN billing_obligations b ON b.id=x.obligation_id
  JOIN organizations o ON o.id=b.organization_id
  JOIN billing_quotation_references r ON r.obligation_id=b.id
  JOIN billing_quotation_banks bank ON bank.obligation_id=b.id AND bank.revision=x.quote_revision
  LEFT JOIN billing_token_purchase_quotes p ON p.obligation_id=b.id
  LEFT JOIN auctions a ON a.id=b.auction_id LEFT JOIN tender_requests t ON t.id=b.tender_id`;
const quoteFields=`b.id,b.organization_id,x.quote_revision AS revision,r.reference,o.name AS company,
  coalesce(a.responsible_user_id,t.responsible_user_id) AS assignee,coalesce(a.title,t.title) AS title,
  coalesce(a.id,t.request_number) AS procurement,q.fee_paise,p.quantity,bank.bank_version AS original_bank,
  a.status AS auction_status,t.status AS tender_status,b.auction_id,b.tender_id,
  EXISTS(SELECT 1 FROM billing_entitlement_reservations tr WHERE tr.obligation_id=b.id AND tr.quote_revision=x.quote_revision) AS token_covered,
  (SELECT c.eligible FROM billing_cancellations c WHERE c.obligation_id=b.id AND c.quote_revision=x.quote_revision) AS cancel_eligible,
  (SELECT max(y.quote_revision) FROM billing_quote_acceptances y WHERE y.obligation_id=b.id) AS current_revision`;
const istDate = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});

export function paymentQuote(db:Database.Database,id:string,revision:number,org?:string):Quote {
  const quote=db.prepare(`SELECT ${quoteFields} ${quoteScope}
    WHERE b.id=? AND x.quote_revision=? AND (? IS NULL OR b.organization_id=?)`)
    .get(id,revision,org??null,org??null) as Quote|undefined;
  if (!quote) throw new PaymentError('Payment record unavailable.',404);
  return quote;
}

export function paymentBalance(db:Database.Database,quote:Quote) {
  const applied=db.prepare(`SELECT coalesce(sum(d.cash_applied),0) AS cash,coalesce(sum(d.tds_applied),0) AS tds,
    coalesce(sum(d.excess),0) AS excess FROM billing_payment_decisions d JOIN billing_payment_claims c ON c.id=d.claim_id
    WHERE c.obligation_id=? AND c.quote_revision=? AND d.status='verified'
    AND NOT EXISTS (SELECT 1 FROM billing_payment_reversals v WHERE v.claim_id=d.claim_id)`).get(quote.id,quote.revision) as
    {cash:number;tds:number;excess:number};
  const due=quote.fee_paise*(quote.quantity??1);
  return {due,verifiedCash:applied.cash+applied.excess,cashApplied:applied.cash,tds:applied.tds,excess:applied.excess,
    tdsApplied:applied.tds,excessCash:applied.excess,unappliedTds:0,
    outstanding:quote.cancel_eligible===1&&!pendingPayment(db,quote)?0:due-applied.cash-applied.tds};
}

export function canManagePayment(db:Database.Database,quote:Quote,actor:PaymentActor) {
  if (actor.party==='admin') return true;
  if (actor.org!==quote.organization_id) return false;
  const active=db.prepare(`SELECT 1 FROM platform_users WHERE id=? AND organization_id=? AND status='active' AND role='customer'`)
    .get(actor.userId,actor.org);
  return Boolean(active)&&(quote.assignee===actor.userId||effectiveBillingContacts(db,actor.org).some(contact=>contact.id===actor.userId));
}

export function eligiblePayment(quote:Quote,outstanding:number) {
  return !quote.token_covered&&quote.cancel_eligible!==1&&quote.current_revision===quote.revision&&
    (quote.auction_status!=='cancelled'||quote.cancel_eligible===0)&&quote.tender_status!=='rejected'&&outstanding>0;
}

function recordedReference(db:Database.Database,reference:string) {
  return Boolean(db.prepare(`SELECT 1 FROM billing_ledger_entries WHERE kind='cash_received' AND bank_reference=?
    UNION ALL SELECT 1 FROM billing_unallocated_credits WHERE reference=?`).get(reference,reference));
}

export function bankInstructions(db:Database.Database,version?:number) {
  const bank=version===undefined?settingVersion(db,'bank'):db.prepare(`SELECT revision,document FROM billing_setting_versions
    WHERE revision=? AND kind='bank'`).get(version) as {revision:number;document:string}|undefined;
  if (!bank) throw new PaymentError('Receiving instructions are temporarily unavailable.');
  return {version:bank.revision,values:JSON.parse(bank.document) as Record<string,string>};
}

export function paymentNotices(db:Database.Database,quote:Quote,title:string,message:string,admin:boolean,includeContacts=false) {
  const notices:Notice[]=[];
  const target=(realm:string)=>`/${realm}/billing/payments?quote=${encodeURIComponent(quote.id)}&revision=${quote.revision}`;
  if (admin) notices.push(persistNotification(db,{recipient_role:'admin',type:'billing_policy_changed',title,message,
    reference_id:quote.id,target_url:target('admin')}));
  const recipients=new Set(quote.assignee?[quote.assignee]:[]);
  if (!quote.assignee||includeContacts) for (const person of effectiveBillingContacts(db,quote.organization_id)) recipients.add(person.id);
  if (recipients.size) notices.push(persistNotification(db,{recipient_role:'customer',recipient_org_id:quote.organization_id,
    recipient_user_ids:[...recipients],emailRecipients:true,type:'billing_policy_changed',title,message,
    reference_id:quote.id,target_url:target('customer')}));
  return notices;
}

export function auditPaymentAction(db:Database.Database,quote:Quote,actor:string,action:string,result:string,reason:string,operationId:string=randomUUID()) {
  db.prepare(`INSERT INTO billing_audit_events(organization_id,obligation_id,actor_id,action,resulting_state,
    reason,resulting_revision,operation_id,operation_digest) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(quote.organization_id,quote.id,actor,action,result,reason,quote.revision,operationId,
      createHash('sha256').update(JSON.stringify([quote.id,quote.revision,actor,action,result,reason])).digest('hex'));
}

function operationId(value:unknown) {
  if (typeof value!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))
    throw new PaymentError('A valid operation reference is required.',400);
  return value.toLowerCase();
}

function text(value:unknown,label:string,required=true,max=500) {
  const clean=typeof value==='string'?value.trim():'';
  if ((required&&!clean)||clean.length>max) throw new PaymentError(`Enter a valid ${label}.`,400);
  return clean;
}

export function normalizePaymentReference(value:unknown) {
  const normalized=text(value,'transfer reference',true,80).replace(/[ \t]/g,'').toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9./-]{3,63}$/.test(normalized))
    throw new PaymentError('Enter the reference as shown by your bank, including any leading zeros.',400);
  return normalized;
}

export function date(value:unknown) {
  const input=text(value,'transfer date',true,10);
  const parsed=new Date(input+'T00:00:00Z');
  const todayParts=istDate.formatToParts(Date.now());
  const today=['year','month','day'].map(type=>todayParts.find(part=>part.type===type)?.value).join('-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==input||
      input<'2000-01-01'||input>today) throw new PaymentError('Enter an actual transfer date on or before today.',400);
  return input;
}

function rupees(value:unknown,label:string,positive:boolean) {
  try {return parseRupees(value,{positive});}
  catch {throw new PaymentError(`Enter a valid ${label} in INR with at most two decimal places.`,400);}
}

export function pendingPayment(db:Database.Database,quote:Quote) {
  return Boolean(db.prepare('SELECT 1 FROM billing_payment_claims WHERE obligation_id=? AND quote_revision=? AND closed_at IS NULL').get(quote.id,quote.revision));
}

export function submitPayment(db:Database.Database,id:string,revision:number,input:Record<string,unknown>,actor:PaymentActor|FinanceCapability) {
  const reference=normalizePaymentReference(input.reference);
  const amount=rupees(input.amount,'reported transfer amount',true);
  const dateOfTransfer=date(input.transferDate);
  const method=input.method;
  if (typeof method!=='string'||!['NEFT','RTGS','IMPS','UPI','Other'].includes(method)) throw new PaymentError('Choose the transfer method.',400);
  const email=text(input.financeEmail,'finance email',false,254);
  if (email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PaymentError('Enter a valid finance email.',400);
  const op=operationId(input.operationId);
  return db.transaction(()=>{
    const external='digest' in actor;
    const quote=paymentQuote(db,id,revision,external?actor.organization_id:actor.party==='customer'?actor.org:undefined);
    const bank=bankInstructions(db);
    const now=Date.now();
    if (external) {
      const valid=db.prepare('SELECT 1 FROM billing_finance_links WHERE digest=? AND obligation_id=? AND quote_revision=? AND bank_version=? AND revoked_at IS NULL AND expires_at>?')
        .get(actor.digest,id,revision,bank.version,now);
      if (!valid) throw new PaymentError('Finance link unavailable.',404);
    } else if (!canManagePayment(db,quote,actor)) throw new PaymentError('Billing authority is required.',403);
    const prior=db.prepare(`SELECT * FROM billing_payment_claims WHERE obligation_id=? AND quote_revision=? AND operation_id=?`)
      .get(id,revision,op) as Claim|undefined;
    if (prior) {
      if (prior.reference!==reference||prior.reported_paise!==amount||prior.transfer_date!==dateOfTransfer||prior.method!==method||
          prior.finance_email!==(email||null)||prior.finance_digest!==(external?actor.digest:null)||
          prior.submitted_by!==(external?null:actor.userId)) throw new PaymentError('The request reference is already in use.');
      return {id:prior.id,notices:[] as Notice[]};
    }
    if (!eligiblePayment(quote,paymentBalance(db,quote).outstanding)) throw new PaymentError('This quotation is closed to new submissions.');
    assertClaimArrangement(db,quote);
    if (pendingPayment(db,quote)) throw new PaymentError('A submission is already pending verification.');
    if (db.prepare('SELECT 1 FROM billing_payment_claims WHERE reference=? AND closed_at IS NULL').get(reference)||recordedReference(db,reference))
      throw new PaymentError('This transfer reference cannot be submitted. Check it or contact billing support.');
    if (!external&&input.bankVersion!==bank.version) throw new PaymentError('Payment instructions changed. Review the current instructions before submitting.');
    const claimId=randomUUID();
    db.prepare(`INSERT INTO billing_payment_claims(id,obligation_id,organization_id,quote_revision,reference,reported_paise,
      transfer_date,method,finance_email,bank_version,submitted_by,finance_digest,submitted_at,operation_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(claimId,id,quote.organization_id,revision,reference,amount,dateOfTransfer,method,
        email||null,bank.version,external?null:actor.userId,external?actor.digest:null,now,op);
    issueDocumentNumber(db,'NTA-ACK',claimId,now);
    return {id:claimId,notices:paymentNotices(db,quote,'Payment reference submitted','A transfer reference is pending independent bank verification.',true)};
  }).immediate();
}

function findClaim(db:Database.Database,id:string) {
  const claim=db.prepare('SELECT * FROM billing_payment_claims WHERE id=?').get(id) as Claim|undefined;
  if (!claim) throw new PaymentError('Payment submission unavailable.',404);
  return claim;
}

function issuePurchase(db:Database.Database,quote:Quote,closingClaim:string,now:number) {
  if (quote.quantity===null) return;
  const issue=randomUUID();
  // The immutable range (issue ID, ordinal) identifies each token without materializing an unbounded row per unit.
  db.prepare('INSERT INTO billing_entitlement_issues VALUES (?,?,?,?,?,?,?,?,?)')
    .run(issue,quote.id,quote.organization_id,quote.revision,'purchase',quote.quantity,quote.fee_paise,closingClaim,now);
  const funding=db.prepare(`SELECT d.claim_id,d.cash_applied,d.tds_applied FROM billing_payment_decisions d
    JOIN billing_payment_claims c ON c.id=d.claim_id WHERE c.obligation_id=? AND c.quote_revision=? AND d.status='verified'
    AND NOT EXISTS (SELECT 1 FROM billing_payment_reversals r WHERE r.claim_id=c.id) ORDER BY d.decided_at,d.claim_id`)
    .all(quote.id,quote.revision) as Pick<Decision,'claim_id'|'cash_applied'|'tds_applied'>[];
  const insert=db.prepare('INSERT INTO billing_entitlement_funding VALUES (?,?,?,?,?)');
  let position=0;
  for (const source of funding) {
    insert.run(issue,source.claim_id,position,source.cash_applied,source.tds_applied);
    position+=source.cash_applied+source.tds_applied;
  }
  if (position!==quote.fee_paise*quote.quantity) throw new Error('Purchased entitlement funding total does not match the quote.');
}

export function decidePayment(db:Database.Database,userId:string,id:string,input:Record<string,unknown>) {
  const verified=input.action==='verify';
  if (!verified&&input.action!=='reject') throw new PaymentError('Choose verify or reject.',400);
  const operation=operationId(input.operationId);
  const reason=text(input.reason,verified?'reconciliation note':'rejection reason',!verified);
  const cash=verified?rupees(input.cash,'verified bank credit',true):0;
  const tdsInput=typeof input.tds==='string'&&input.tds.trim()===''?'0':input.tds??'0';
  const tds=verified?rupees(tdsInput,'verified TDS',false):0;
  const evidence=tds>0?text(input.tdsEvidence,'verified TDS evidence reference'):'';
  const reference=verified?normalizePaymentReference(input.verifiedReference):null;
  const verifiedDate=verified?date(input.verifiedDate):null;
  if (verified&&input.confirmBankCredit!==true) throw new PaymentError('Confirm the credit against the bank account first.',400);
  const digest=createHash('sha256').update(JSON.stringify([id,userId,input.action,reason,cash,tds,evidence,reference,verifiedDate,input.receivingBankVersion])).digest('hex');
  return db.transaction(()=>{
    const claim=findClaim(db,id);
    const prior=db.prepare('SELECT * FROM billing_payment_decisions WHERE claim_id=?').get(id) as Decision|undefined;
    if (prior&&prior.operation_id===operation&&prior.operation_digest===digest) return {notices:[] as Notice[]};
    if (prior||claim.closed_at!==null) throw new PaymentError('This submission already has a decision.');
    if (db.prepare('SELECT 1 FROM billing_payment_decisions WHERE operation_id=?').get(operation)) throw new PaymentError('The operation reference is already in use.');
    const quote=paymentQuote(db,claim.obligation_id,claim.quote_revision,claim.organization_id);
    if (db.prepare('SELECT 1 FROM billing_audit_events WHERE organization_id=? AND operation_id=?').get(quote.organization_id,operation))
      throw new PaymentError('The operation reference is already in use.');
    const balance=paymentBalance(db,quote);
    const now=Date.now();
    let cashEntry:string|null=null,tdsEntry:string|null=null,receipt:string|null=null,bankVersion:number|null=null;
    let cashApplied=0,excess=0;
    if (verified) {
      if (!eligiblePayment(quote,balance.outstanding)&&
          !(quote.cancel_eligible===1&&!quote.token_covered&&balance.outstanding>0))
        throw new PaymentError('This quotation is closed to allocation. Reconcile the transfer separately.');
      if (reference!==claim.reference&&!reason) throw new PaymentError('Explain why the verified bank reference differs from the submitted reference.',400);
      if (!reason&&db.prepare('SELECT 1 FROM billing_payment_flags WHERE claim_id=?').get(id))
        throw new PaymentError('Explain how you resolved the report on this payment.',400);
      if (recordedReference(db,reference!))
        throw new PaymentError('This bank transaction cannot be credited again.');
      const current=bankInstructions(db).version;
      const chosen=input.receivingBankVersion??claim.bank_version;
      if (typeof chosen!=='number'||!Number.isSafeInteger(chosen)||![quote.original_bank,current,claim.bank_version].includes(chosen))
        throw new PaymentError('Choose the bank instruction version used for this credit.',400);
      if ((chosen!==current||chosen!==claim.bank_version)&&!reason) throw new PaymentError('Record how the historical bank credit was reconciled.',400);
      if (cash>MAX_PAISE-balance.verifiedCash||tds>balance.outstanding)
        throw new PaymentError('The amounts exceed the supported balance or remaining quotation value.',400);
      bankVersion=chosen;
      cashApplied=Math.min(cash,balance.outstanding-tds);
      excess=cash-cashApplied;
      const ledger=db.prepare(`INSERT INTO billing_ledger_entries(id,obligation_id,organization_id,quote_revision,
        kind,amount_paise,bank_reference,recorded_by,recorded_at) VALUES (?,?,?,?,?,?,?,?,?)`);
      cashEntry=randomUUID();
      ledger.run(cashEntry,quote.id,quote.organization_id,quote.revision,'cash_received',cash,reference,userId,new Date(now).toISOString());
      if (tds>0) {
        tdsEntry=randomUUID();
        ledger.run(tdsEntry,quote.id,quote.organization_id,quote.revision,'tds_verified',tds,null,userId,new Date(now).toISOString());
      }
      receipt=issueDocumentNumber(db,'NTR',id,now);
    }
    const remaining=balance.outstanding-cashApplied-tds;
    db.prepare('INSERT INTO billing_payment_decisions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id,verified?'verified':'rejected',userId,now,reason,verifiedDate,bankVersion,receipt,
        cashEntry,tdsEntry,evidence||null,cashApplied,tds,excess,remaining,operation,digest);
    db.prepare('UPDATE billing_payment_claims SET closed_at=? WHERE id=?').run(now,id);
    auditPaymentAction(db,quote,userId,verified?'payment_verified':'payment_rejected',verified?'verified':'rejected',reason,operation);
    if (verified&&remaining===0) {
      issuePurchase(db,quote,id,now);
      revokeQuoteLinks(db,quote,'settled',now);
    }
    const notices=paymentNotices(db,quote,verified?'Payment verified':'Payment submission rejected',
      verified?'A bank credit was independently verified. Review the updated balance and receipt.':'Review the reason in Payments before resubmitting.',false);
    if (verified) notices.push(...releaseCompanyHoldsBeforeStart(db,quote.organization_id,now));
    if (verified&&remaining===0&&quote.quantity) notices.push(...paymentNotices(db,quote,'Auction tokens issued',
      'The verified purchase is settled. Review the available tokens in Billing.',false,true));
    return {notices};
  }).immediate();
}

export function revokeQuoteLinks(db:Database.Database,quote:Quote,reason:string,now=Date.now()) {
  return db.prepare(`UPDATE billing_finance_links SET revoked_at=?,revoke_reason=? WHERE obligation_id=? AND quote_revision=? AND revoked_at IS NULL`)
    .run(now,reason,quote.id,quote.revision).changes;
}

export function reportPaymentClaim(db:Database.Database,actor:PaymentActor,id:string,input:Record<string,unknown>) {
  const reason=text(input.reason,'report reason');
  return db.transaction(()=>{
    const claim=findClaim(db,id);
    const quote=paymentQuote(db,claim.obligation_id,claim.quote_revision,actor.party==='customer'?actor.org:undefined);
    if (!canManagePayment(db,quote,actor)) throw new PaymentError('Billing authority is required.',403);
    if (claim.closed_at!==null) throw new PaymentError('This submission already has a decision.');
    const now=Date.now();
    const saved=db.prepare('INSERT OR IGNORE INTO billing_payment_flags VALUES (?,?,?,?)').run(id,actor.userId,now,reason);
    if (!saved.changes) return {notices:[] as Notice[]};
    revokeQuoteLinks(db,quote,'payment claim reported',now);
    auditPaymentAction(db,quote,actor.userId,'payment_claim_reported','pending_review',reason);
    return {notices:paymentNotices(db,quote,'Payment submission reported','The pending submission needs review. Any previously shared finance link was revoked.',true,true)};
  }).immediate();
}

export function recordUnallocatedCredit(db:Database.Database,actorId:string,id:string,revision:number,input:Record<string,unknown>) {
  if (input.confirmBankCredit!==true) throw new PaymentError('Confirm the actual bank credit.',400);
  const op=operationId(input.operationId);
  const reference=normalizePaymentReference(input.reference);
  const amount=rupees(input.cash,'verified bank credit',true);
  const transferDate=date(input.transferDate);
  const resolution=text(input.reason,'manual reconciliation note');
  return db.transaction(()=>{
    const quote=paymentQuote(db,id,revision);
    let restricted=false;
    try {assertClaimArrangement(db,quote);}
    catch(error) {if (error instanceof PaymentError) restricted=true; else throw error;}
    if (eligiblePayment(quote,paymentBalance(db,quote).outstanding)&&!restricted)
      throw new PaymentError('Use ordinary verification for an open payable quotation.');
    const bank=input.receivingBankVersion;
    if (typeof bank!=='number'||!Number.isSafeInteger(bank)) throw new PaymentError('Select the receiving account version used.',400);
    bankInstructions(db,bank);
    const prior=db.prepare('SELECT * FROM billing_unallocated_credits WHERE id=?').get(op) as
      {obligation_id:string;quote_revision:number;reference:string;amount_paise:number;actor_id:string;resolution:string;transfer_date:string;bank_version:number}|undefined;
    if (prior&&prior.actor_id===actorId&&prior.obligation_id===id&&prior.quote_revision===revision&&prior.reference===reference&&
        prior.amount_paise===amount&&prior.resolution===resolution&&prior.transfer_date===transferDate&&prior.bank_version===bank) return;
    if (prior||recordedReference(db,reference)) throw new PaymentError('This bank transaction is already recorded.');
    db.prepare('INSERT INTO billing_unallocated_credits VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(op,id,quote.organization_id,revision,reference,amount,bank,transferDate,actorId,Date.now(),resolution);
    auditPaymentAction(db,quote,actorId,'unallocated_credit_recorded','unallocated',resolution,op);
  }).immediate();
}

export function reversePayment(db:Database.Database,userId:string,id:string,input:Record<string,unknown>) {
  const reason=text(input.reason,'reversal reason');
  return performProtectedAction(db,userId,'payment-reversal',id,input.operationId,input.pin,()=>{
    const claim=findClaim(db,id);
    const decision=db.prepare("SELECT * FROM billing_payment_decisions WHERE claim_id=? AND status='verified'").get(id) as Decision|undefined;
    if (!decision||db.prepare('SELECT 1 FROM billing_payment_reversals WHERE claim_id=?').get(id))
      throw new PaymentError('This verified payment is unavailable for reversal.');
    const quote=paymentQuote(db,claim.obligation_id,claim.quote_revision,claim.organization_id);
    if (db.prepare(`SELECT 1 FROM billing_ledger_entries WHERE obligation_id=? AND quote_revision=?
      AND kind IN ('refund_paid','excess_returned')`).get(quote.id,quote.revision))
      throw new PaymentError('Resolve the linked outgoing settlement before reversing this payment.');
    if (db.prepare(`SELECT 1 FROM billing_entitlement_funding f JOIN billing_entitlement_reservations r ON r.issue_id=f.issue_id
      WHERE f.claim_id=?`).get(id)) throw new PaymentError('Resolve the reserved or consumed tokens before reversing their funding.');
    if (db.prepare(`SELECT 1 FROM billing_refund_status WHERE obligation_id=? AND quote_revision=? AND status NOT IN ('rejected','withdrawn')
      UNION ALL SELECT 1 FROM billing_auction_passes WHERE obligation_id=? AND quote_revision=?`)
      .get(quote.id,quote.revision,quote.id,quote.revision))
      throw new PaymentError('Resolve the linked refund or Auction Pass before reversing this payment.');
    const now=Date.now();
    const ledger=db.prepare(`INSERT INTO billing_ledger_entries(id,obligation_id,organization_id,quote_revision,kind,
      amount_paise,reverses_id,recorded_by,recorded_at)
      SELECT ?,obligation_id,organization_id,quote_revision,'reversal',amount_paise,id,?,? FROM billing_ledger_entries WHERE id=?`);
    for (const entry of [decision.cash_entry,decision.tds_entry]) if (entry) ledger.run(randomUUID(),userId,new Date(now).toISOString(),entry);
    const outstanding=paymentBalance(db,quote).outstanding+decision.cash_applied+decision.tds_applied;
    db.prepare('INSERT INTO billing_payment_reversals VALUES (?,?,?,?,?)').run(id,userId,now,reason,outstanding);
    db.prepare(`INSERT OR IGNORE INTO billing_entitlement_invalidations(issue_id,reversal_claim)
      SELECT issue_id,? FROM billing_entitlement_funding WHERE claim_id=?`).run(id,id);
    revokeQuoteLinks(db,quote,'payment corrected',now);
    auditPaymentAction(db,quote,userId,'payment_reversed','reversed',reason,operationId(input.operationId));
    return {notices:paymentNotices(db,quote,'Payment corrected','A verified payment was reversed. Review your updated billing record.',false,true)};
  });
}

export function listPayments(db:Database.Database,actor:PaymentActor,search:string,page:number,status:string,company?:string) {
  const rows=db.prepare(`SELECT ${quoteFields},last_claim.id AS claim_id,last_claim.reference AS submitted_reference,
    last_claim.reported_paise,last_claim.submitted_at,CASE WHEN reversed.claim_id IS NOT NULL THEN 'reversed'
      WHEN decision.status IS NOT NULL THEN decision.status WHEN last_claim.id IS NOT NULL THEN 'pending' ELSE 'unsubmitted' END AS claim_status
    ${quoteScope}
    LEFT JOIN billing_payment_claims last_claim ON last_claim.id=(SELECT c.id FROM billing_payment_claims c
      WHERE c.obligation_id=b.id AND c.quote_revision=x.quote_revision ORDER BY c.submitted_at DESC,c.id DESC LIMIT 1)
    LEFT JOIN billing_payment_decisions decision ON decision.claim_id=last_claim.id
    LEFT JOIN billing_payment_reversals reversed ON reversed.claim_id=last_claim.id
    WHERE (@org IS NULL OR b.organization_id=@org)
      AND instr(lower(r.reference||' '||o.name||' '||coalesce(a.title,t.title,'token purchase')||' '||
        CASE WHEN @admin THEN coalesce(last_claim.reference,'') ELSE '' END),@q)>0
      AND (@status='' OR claim_status=@status)
    ORDER BY CASE WHEN claim_status='pending' THEN 0 ELSE 1 END,coalesce(last_claim.submitted_at,0) DESC,x.accepted_at DESC,b.id LIMIT 21 OFFSET @offset`)
    .all({org:actor.party==='customer'?actor.org:company??null,admin:actor.party==='admin'?1:0,q:search.toLowerCase(),status,offset:page*20}) as (Quote&Record<string,unknown>)[];
  return {rows:rows.slice(0,20).map(row=>({...row,balance:paymentBalance(db,row),
    submitted_reference:actor.party==='admin'||canManagePayment(db,row,actor)?row.submitted_reference:null})),more:rows.length>20};
}

export function readPayment(db:Database.Database,actor:PaymentActor,id:string,revision:number,page:number,company?:string,focusClaim?:string) {
  const quote=paymentQuote(db,id,revision,actor.party==='customer'?actor.org:company);
  const manage=canManagePayment(db,quote,actor);
  const balance=paymentBalance(db,quote);
  let restriction:string|null=null;
  try {assertClaimArrangement(db,quote);}
  catch(error) {if (error instanceof PaymentError) restriction=error.message; else throw error;}
  if (reservationFor(db,id)) restriction='An auction token already covers this quotation.';
  const open=eligiblePayment(quote,balance.outstanding)&&!restriction;
  const current=manage&&open?bankInstructions(db):null;
  const rows=db.prepare(`SELECT c.id,c.submitted_at,c.reported_paise,c.transfer_date,c.method,c.bank_version,
    CASE WHEN @manage THEN c.reference END AS reference,CASE WHEN @manage THEN c.finance_email END AS finance_email,
    d.status,CASE WHEN d.status='rejected' OR @admin THEN d.reason END AS reason,d.decided_at,d.receipt_number,d.verified_date,
    d.remaining,d.cash_applied,d.tds_applied,d.excess,d.bank_version AS receiving_bank_version,
    CASE WHEN @admin THEN verifier.full_name END AS verifier,
    CASE WHEN @manage THEN cash.bank_reference END AS verified_reference,r.reversed_at,
    CASE WHEN @admin THEN r.reason END AS reversal_reason,flag.reported_at,
    CASE WHEN @admin THEN flag.reason END AS report_reason
    FROM billing_payment_claims c LEFT JOIN billing_payment_decisions d ON d.claim_id=c.id
    LEFT JOIN billing_ledger_entries cash ON cash.id=d.cash_entry LEFT JOIN billing_payment_reversals r ON r.claim_id=c.id
    LEFT JOIN billing_payment_flags flag ON flag.claim_id=c.id
    LEFT JOIN platform_users verifier ON verifier.id=d.actor_id
    WHERE c.obligation_id=@id AND c.quote_revision=@rev AND (@claim IS NULL OR c.id=@claim)
    ORDER BY c.submitted_at DESC,c.id DESC LIMIT 21 OFFSET @offset`)
    .all({manage:manage?1:0,admin:actor.party==='admin'?1:0,id,rev:revision,claim:focusClaim??null,offset:page*20});
  if (focusClaim&&!rows.length) throw new PaymentError('Payment submission unavailable.',404);
  const link=current?db.prepare(`SELECT issued_at,expires_at FROM billing_finance_links WHERE obligation_id=? AND quote_revision=?
    AND bank_version=? AND revoked_at IS NULL AND expires_at>?`).get(id,revision,current.version,Date.now()):null;
  const bankVersions=actor.party==='admin'
    ? [...new Set([quote.original_bank,bankInstructions(db).version,...rows.map(row=>(row as {bank_version:number}).bank_version)])]
      .map(version=>bankInstructions(db,version))
    : [];
  const unallocated=actor.party==='admin'&&!focusClaim?db.prepare(`SELECT id,reference,amount_paise,transfer_date,resolution FROM billing_unallocated_credits
    WHERE obligation_id=? AND quote_revision=? ORDER BY recorded_at DESC,id LIMIT 21 OFFSET ?`).all(id,revision,page*20):[];
  return {quote,balance,manage,open,restriction,bank:current,bankVersions,link,pending:pendingPayment(db,quote),claims:rows.slice(0,20),
    unallocated:unallocated.slice(0,20),more:rows.length>20||unallocated.length>20};
}

export function paymentDocument(db:Database.Database,actor:PaymentActor,id:string) {
  const claim=findClaim(db,id);
  const quote=paymentQuote(db,claim.obligation_id,claim.quote_revision,actor.party==='customer'?actor.org:undefined);
  if (!canManagePayment(db,quote,actor)) throw new PaymentError('Payment document unavailable.',404);
  const decision=db.prepare('SELECT * FROM billing_payment_decisions WHERE claim_id=?').get(id) as Decision|undefined;
  const credit=decision?.cash_entry?db.prepare('SELECT amount_paise,bank_reference FROM billing_ledger_entries WHERE id=?')
    .get(decision.cash_entry) as {amount_paise:number;bank_reference:string}|undefined:undefined;
  const reversal=db.prepare('SELECT reversed_at,reason FROM billing_payment_reversals WHERE claim_id=?').get(id) as {reversed_at:number;reason:string}|undefined;
  const acknowledgment= db.prepare("SELECT reference FROM billing_document_numbers WHERE series='NTA-ACK' AND record_id=?")
    .pluck().get(id) as string|undefined;
  return {claim,quote,decision,credit,reversal,acknowledgment};
}

export function listEntitlements(db:Database.Database,actor:PaymentActor,org:string|null,search:string,page:number) {
  const company=actor.party==='customer'?actor.org:org;
  const totals={purchased:0n,passes:0n,reserved:0n,consumed:0n,refundLocked:0n,refunded:0n,reversed:0n};
  const counts=db.prepare(`SELECT e.quantity,e.origin,i.issue_id AS reversed,
    (SELECT count(*) FROM billing_active_reservations r WHERE r.issue_id=e.id) AS allocated,
    (SELECT count(*) FROM billing_active_reservations r JOIN billing_auction_launches l ON l.obligation_id=r.obligation_id
      WHERE r.issue_id=e.id AND l.mechanism='token') AS consumed,
    (SELECT count(*) FROM billing_refund_status r WHERE r.issue_id=e.id AND r.status IN ('requested','approved','processing')) AS locked,
    (SELECT count(*) FROM billing_refund_status r WHERE r.issue_id=e.id AND r.status='completed') AS refunded
    FROM billing_entitlements e LEFT JOIN billing_entitlement_invalidations i ON i.issue_id=e.id
    WHERE (? IS NULL OR e.organization_id=?)`).iterate(company,company) as Iterable<{
      quantity:number;origin:string;reversed:string|null;allocated:number;consumed:number;locked:number;refunded:number}>;
  for (const item of counts) {
    if (item.reversed) {totals.reversed+=BigInt(item.quantity);continue;}
    totals[item.origin==='cancellation'?'passes':'purchased']+=BigInt(item.quantity-item.allocated-item.locked-item.refunded);
    totals.reserved+=BigInt(item.allocated-item.consumed);
    totals.consumed+=BigInt(item.consumed);
    totals.refundLocked+=BigInt(item.locked);
    totals.refunded+=BigInt(item.refunded);
  }
  const available=(totals.purchased+totals.passes).toString();
  const rows=db.prepare(`SELECT e.*,o.name AS company,r.reference,i.reversal_claim,
      (SELECT count(*) FROM billing_active_reservations t WHERE t.issue_id=e.id) AS allocated_count,
      (SELECT count(*) FROM billing_blocked_entitlements t WHERE t.issue_id=e.id) AS refund_count,
      (SELECT count(*) FROM billing_active_reservations t JOIN billing_auction_launches l ON l.obligation_id=t.obligation_id
        WHERE t.issue_id=e.id AND l.mechanism='token') AS consumed_count,
      d.receipt_number,e.closing_claim AS receipt_claim
    FROM billing_entitlements e JOIN organizations o ON o.id=e.organization_id
    JOIN billing_quotation_references r ON r.obligation_id=e.obligation_id
    LEFT JOIN billing_entitlement_invalidations i ON i.issue_id=e.id
    LEFT JOIN billing_payment_decisions d ON d.claim_id=e.closing_claim
    WHERE (@org IS NULL OR e.organization_id=@org) AND instr(lower(o.name||' '||r.reference),@q)>0
    ORDER BY e.issued_at DESC,e.id LIMIT 21 OFFSET @offset`).all({org:company,q:search.toLowerCase(),offset:page*20}) as
    {obligation_id:string;quote_revision:number}[];
  return {available,totals:Object.fromEntries(Object.entries(totals).map(([key,value])=>[key,value.toString()])),rows:rows.slice(0,20).map(row=>({...row,canDownload:actor.party==='admin'||
    canManagePayment(db,paymentQuote(db,row.obligation_id,row.quote_revision,actor.org),actor)})),more:rows.length>20};
}

export function listEntitlementUnits(db:Database.Database,actor:PaymentActor,id:string,page:number,company:string|null=null) {
  const org=actor.party==='customer'?actor.org:company;
  const issue=db.prepare(`SELECT e.id,e.quantity,e.organization_id,e.origin,e.unit_paise,e.issued_at,e.obligation_id,
    e.quote_revision,e.closing_claim AS receipt_claim,r.reference,i.issue_id AS reversal_claim
    FROM billing_entitlements e JOIN billing_quotation_references r ON r.obligation_id=e.obligation_id
    LEFT JOIN billing_entitlement_invalidations i ON i.issue_id=e.id WHERE e.id=? AND (? IS NULL OR e.organization_id=?)`)
    .get(id,org,org) as {quantity:number;organization_id:string;obligation_id:string;quote_revision:number}|undefined;
  if (!issue) throw new PaymentError('Token unavailable.',404);
  const first=page*20+1,last=first+Math.min(19,issue.quantity-first);
  const rows=db.prepare(`WITH RECURSIVE units(ordinal) AS (SELECT @first WHERE @first<=@last UNION ALL
      SELECT ordinal+1 FROM units WHERE ordinal<@last)
    SELECT u.ordinal,CASE WHEN f.status='completed' THEN 'Refunded' WHEN f.id IS NOT NULL THEN 'Refund locked'
      WHEN l.mechanism='token' THEN 'Consumed' WHEN r.issue_id IS NOT NULL THEN 'Reserved'
      WHEN i.issue_id IS NOT NULL THEN 'Funding reversed' ELSE 'Available' END AS status
    FROM units u LEFT JOIN billing_entitlement_invalidations i ON i.issue_id=@id
    LEFT JOIN billing_active_reservations r ON r.issue_id=@id AND r.ordinal=u.ordinal
    LEFT JOIN billing_auction_launches l ON l.obligation_id=r.obligation_id
    LEFT JOIN billing_refund_status f ON f.issue_id=@id AND f.ordinal=u.ordinal AND f.status NOT IN ('rejected','withdrawn')
    ORDER BY u.ordinal`).all({id,first,last});
  const canDownload=actor.party==='admin'||canManagePayment(db,paymentQuote(db,issue.obligation_id,issue.quote_revision,issue.organization_id),actor);
  return {issue:{...issue,canDownload},rows,more:last<issue.quantity};
}

export function paymentCompany(db:Database.Database,id:string) {
  const company=db.prepare('SELECT id,name,email FROM organizations WHERE id=?').get(id) as {id:string;name:string;email:string}|undefined;
  if (!company) throw new PaymentError('Company unavailable.',404);
  return company;
}

const allocationsFor=(scope:string)=>`SELECT c.obligation_id,c.quote_revision,sum(d.cash_applied) AS cash_applied,
    sum(d.tds_applied) AS tds_applied,sum(d.excess) AS excess_cash
  FROM billing_payment_claims c JOIN billing_payment_decisions d ON d.claim_id=c.id AND d.status='verified'
  LEFT JOIN billing_payment_reversals v ON v.claim_id=d.claim_id
  WHERE ${scope} AND v.claim_id IS NULL GROUP BY c.obligation_id,c.quote_revision`;
const currentAllocation=allocationsFor('c.organization_id=@org');

export function billingPaymentPositions(db:Database.Database,organizations:string[]|null) {
  const scope=(alias:string)=>`(@organizations IS NULL OR ${alias}.organization_id IN (SELECT value FROM json_each(@organizations)))`;
  const rows=db.prepare(`WITH allocated AS (${allocationsFor(scope('c'))})
    SELECT ${quoteFields},coalesce(allocated.cash_applied,0) AS cash,
      coalesce(allocated.tds_applied,0) AS tds,coalesce(allocated.excess_cash,0) AS excess,
      EXISTS(SELECT 1 FROM billing_payment_claims c WHERE c.obligation_id=b.id AND c.quote_revision=x.quote_revision
        AND c.closed_at IS NULL) AS pending,
      (SELECT d.status FROM billing_payment_claims c LEFT JOIN billing_payment_decisions d ON d.claim_id=c.id
        WHERE c.obligation_id=b.id AND c.quote_revision=x.quote_revision ORDER BY c.submitted_at DESC,c.id DESC LIMIT 1) AS latestDecision
    ${quoteScope} LEFT JOIN allocated ON allocated.obligation_id=b.id AND allocated.quote_revision=x.quote_revision
    WHERE ${scope('b')} ORDER BY x.accepted_at DESC,b.id`).all({
      organizations:organizations===null?null:JSON.stringify(organizations),
    }) as (Quote&{cash:number;tds:number;excess:number;pending:number;latestDecision:string|null})[];
  return rows.map(row=>{
    const open=row.fee_paise*(row.quantity??1)-row.cash-row.tds;
    return {...row,open:row.cancel_eligible===1&&!row.pending?0:open,outstanding:eligiblePayment(row,open)?open:0};
  });
}

export function companyPaymentSummary(db:Database.Database,id:string) {
  const company=paymentCompany(db,id);
  const rows=db.prepare(`WITH allocated AS (${currentAllocation})
    SELECT ${quoteFields},coalesce(allocated.cash_applied,0) AS cash_applied,coalesce(allocated.tds_applied,0) AS tds_applied,
      coalesce(allocated.excess_cash,0) AS excess_cash
    ${quoteScope} LEFT JOIN allocated ON allocated.obligation_id=b.id AND allocated.quote_revision=x.quote_revision
    WHERE b.organization_id=@org`).iterate({org:id}) as Iterable<Quote&{cash_applied:number;tds_applied:number;excess_cash:number}>;
  let cashApplied=0n,tdsApplied=0n,excessCash=0n,outstanding=0n;
  for (const row of rows) {
    cashApplied+=BigInt(row.cash_applied);
    tdsApplied+=BigInt(row.tds_applied);
    excessCash+=BigInt(row.excess_cash);
    const due=row.fee_paise*(row.quantity??1)-row.cash_applied-row.tds_applied;
    if (eligiblePayment(row,due)) outstanding+=BigInt(due);
  }
  const unallocated=db.prepare('SELECT amount_paise FROM billing_unallocated_credits WHERE organization_id=?')
    .pluck().all(id) as number[];
  const unallocatedCash=unallocated.reduce((total,amount)=>total+BigInt(amount),0n);
  const pending=db.prepare('SELECT count(*) FROM billing_payment_claims WHERE organization_id=? AND closed_at IS NULL').pluck().get(id) as number;
  return {company,pending,verifiedCash:(cashApplied+excessCash+unallocatedCash).toString(),cashApplied:cashApplied.toString(),
    tdsApplied:tdsApplied.toString(),excessCash:excessCash.toString(),outstanding:outstanding.toString(),unallocatedCash:unallocatedCash.toString()};
}

function companyPage(db:Database.Database,search:string,page:number) {
  const rows=db.prepare(`SELECT id FROM organizations WHERE instr(lower(name||' '||id||' '||coalesce(email,'')),?)>0
    ORDER BY name COLLATE NOCASE,id LIMIT 21 OFFSET ?`).pluck().all(search.toLowerCase(),page*20) as string[];
  return {ids:rows.slice(0,20),more:rows.length>20};
}

export function paymentCompanies(db:Database.Database,search:string,page:number) {
  const {ids,more}=companyPage(db,search,page);
  return {rows:ids.map(id=>companyPaymentSummary(db,id)),more};
}

export function paymentClaimDirectory(db:Database.Database,company:string|null,status:string,search:string,page:number,reportedOnly=false) {
  const rows=db.prepare(`WITH claims AS (
    SELECT ${quoteFields},c.id AS claim_id,c.reference AS submitted_reference,c.reported_paise,c.submitted_at,
      CASE WHEN v.claim_id IS NOT NULL THEN 'reversed' WHEN d.claim_id IS NOT NULL THEN d.status ELSE 'pending' END AS claim_status
    ${quoteScope}
    JOIN billing_payment_claims c ON c.obligation_id=b.id AND c.quote_revision=x.quote_revision
    LEFT JOIN billing_payment_decisions d ON d.claim_id=c.id
    LEFT JOIN billing_payment_reversals v ON v.claim_id=c.id
    WHERE (@org IS NULL OR b.organization_id=@org)
      AND (@reported=0 OR EXISTS(SELECT 1 FROM billing_payment_flags f WHERE f.claim_id=c.id))
      AND instr(lower(o.name||' '||o.id||' '||r.reference||' '||c.reference||' '||c.transfer_date),@q)>0
  ) SELECT * FROM claims WHERE claim_status=@status
    ORDER BY submitted_at DESC,claim_id DESC LIMIT 21 OFFSET @offset`)
    .all({org:company,status,q:search.toLowerCase(),reported:reportedOnly?1:0,offset:page*20}) as (Quote&Record<string,unknown>)[];
  return {rows:rows.slice(0,20).map(row=>({...row,balance:paymentBalance(db,row)})),more:rows.length>20};
}

export function companyPaymentHistory(db:Database.Database,id:string,kind:'reconciliation'|'audit',search:string,page:number) {
  paymentCompany(db,id);
  const query=kind==='audit'?`SELECT e.id,e.obligation_id,e.resulting_revision AS revision,r.reference,e.action,e.reason AS note,
      e.recorded_at,u.full_name AS actor FROM billing_audit_events e
    JOIN billing_quotation_references r ON r.obligation_id=e.obligation_id JOIN platform_users u ON u.id=e.actor_id
    WHERE e.organization_id=@org AND (e.action LIKE 'payment_%' OR e.action LIKE 'finance_link_%'
      OR e.action IN ('receiving_bank_changed','unallocated_credit_recorded'))
      AND instr(lower(r.reference||' '||e.action||' '||coalesce(e.reason,'')),@q)>0
    ORDER BY e.id DESC LIMIT 21 OFFSET @offset`:`WITH credits AS (
    SELECT c.id,c.obligation_id,c.quote_revision AS revision,r.reference,cash.bank_reference,d.excess AS cash_paise,
      d.reason AS note,d.decided_at AS recorded_at,'Allocated overpayment' AS kind,d.receipt_number
      FROM billing_payment_decisions d JOIN billing_payment_claims c ON c.id=d.claim_id
      JOIN billing_quotation_references r ON r.obligation_id=c.obligation_id
      JOIN billing_ledger_entries cash ON cash.id=d.cash_entry
      LEFT JOIN billing_payment_reversals v ON v.claim_id=c.id
      WHERE c.organization_id=@org AND d.excess>0 AND v.claim_id IS NULL
    UNION ALL SELECT u.id,u.obligation_id,u.quote_revision,r.reference,u.reference,u.amount_paise,u.resolution,u.recorded_at,'Unallocated bank credit',NULL
      FROM billing_unallocated_credits u JOIN billing_quotation_references r ON r.obligation_id=u.obligation_id WHERE u.organization_id=@org
  ) SELECT * FROM credits WHERE instr(lower(reference||' '||bank_reference||' '||coalesce(note,'')),@q)>0
    ORDER BY recorded_at DESC,id DESC LIMIT 21 OFFSET @offset`;
  const rows=db.prepare(query).all({org:id,q:search.toLowerCase(),offset:page*20});
  return {rows:rows.slice(0,20),more:rows.length>20};
}

type PendingPurchase={id:string;reference:string;revision:number;quantity:number;unit_paise:number;outstanding:number;status:string};
function pendingPurchases(db:Database.Database,org:string,search:string,page?:number) {
  return db.prepare(`WITH allocated AS (${currentAllocation}), purchases AS (
    SELECT b.id,r.reference,q.revision,p.quantity,q.fee_paise AS unit_paise,
      q.fee_paise*p.quantity-coalesce(allocated.cash_applied,0)-coalesce(allocated.tds_applied,0) AS outstanding,
      CASE WHEN x.quote_revision IS NULL THEN 'Awaiting acceptance' ELSE 'Payment outstanding' END AS status
    FROM billing_obligations b JOIN billing_token_purchase_quotes p ON p.obligation_id=b.id
    JOIN billing_quotation_references r ON r.obligation_id=b.id
    JOIN billing_quote_versions q ON q.obligation_id=b.id AND q.revision=coalesce(
      (SELECT max(y.quote_revision) FROM billing_quote_acceptances y WHERE y.obligation_id=b.id),
      (SELECT max(v.revision) FROM billing_quote_versions v WHERE v.obligation_id=b.id))
    JOIN billing_quotation_issues i ON i.obligation_id=b.id AND i.revision=q.revision
    LEFT JOIN billing_quote_acceptances x ON x.obligation_id=b.id AND x.quote_revision=q.revision
    LEFT JOIN allocated ON allocated.obligation_id=b.id AND allocated.quote_revision=q.revision
    WHERE b.organization_id=@org AND (x.quote_revision IS NOT NULL OR i.expires_at>@now)
  ) SELECT * FROM purchases WHERE outstanding>0 AND instr(lower(reference),@q)>0
    ORDER BY reference DESC,id LIMIT @limit OFFSET @offset`).iterate({
    org,now:Date.now(),q:search.toLowerCase(),limit:page===undefined?-1:21,offset:(page??0)*20,
  }) as Iterable<PendingPurchase>;
}

export function companyTokenSummary(db:Database.Database,id:string) {
  const company=paymentCompany(db,id);
  const issued=db.prepare(`SELECT e.quantity,i.issue_id AS invalidated,
    (SELECT count(*) FROM billing_active_reservations r WHERE r.issue_id=e.id)
      +(SELECT count(*) FROM billing_blocked_entitlements r WHERE r.issue_id=e.id) AS allocated FROM billing_entitlements e
    LEFT JOIN billing_entitlement_invalidations i ON i.issue_id=e.id WHERE e.organization_id=?`).iterate(id) as
    Iterable<{quantity:number;invalidated:string|null;allocated:number}>;
  let total=0n,available=0n,pendingCount=0,pendingQuantity=0n;
  for (const item of issued) {
    total+=BigInt(item.quantity);
    if (!item.invalidated) available+=BigInt(item.quantity-item.allocated);
  }
  for (const item of pendingPurchases(db,id,'')) {
    pendingCount++;
    pendingQuantity+=BigInt(item.quantity);
  }
  return {company,available:available.toString(),totalIssued:total.toString(),pendingCount,pendingQuantity:pendingQuantity.toString()};
}

export function tokenCompanies(db:Database.Database,search:string,page:number) {
  const {ids,more}=companyPage(db,search,page);
  return {rows:ids.map(id=>companyTokenSummary(db,id)),more};
}

export function listPendingPurchases(db:Database.Database,actor:PaymentActor,company:string,search:string,page:number) {
  const id=actor.party==='customer'?actor.org:company;
  const rows=[...pendingPurchases(db,id,search,page)];
  return {rows:rows.slice(0,20),more:rows.length>20};
}

export function entitlementFunding(db:Database.Database,actor:PaymentActor,id:string,ordinal:number) {
  const issue=db.prepare(`SELECT e.*,r.reference FROM billing_entitlements e
    JOIN billing_quotation_references r ON r.obligation_id=e.obligation_id
    WHERE e.id=? AND (? IS NULL OR e.organization_id=?)`)
    .get(id,actor.party==='customer'?actor.org:null,actor.party==='customer'?actor.org:null) as
    {quantity:number;unit_paise:number;reference:string;quote_revision:number;issued_at:number;origin:string;obligation_id:string;organization_id:string}|undefined;
  if (!issue||!Number.isSafeInteger(ordinal)||ordinal<1||ordinal>issue.quantity) throw new PaymentError('Token unavailable.',404);
  const start=(ordinal-1)*issue.unit_paise;
  const end=start+issue.unit_paise;
  const sources=db.prepare(`SELECT f.start_paise,f.cash_paise,f.tds_paise,d.receipt_number FROM billing_entitlement_funding f
    JOIN billing_payment_decisions d ON d.claim_id=f.claim_id WHERE f.issue_id=? AND f.start_paise<?
    AND f.start_paise+f.cash_paise+f.tds_paise>? ORDER BY f.start_paise`).all(id,end,start) as
    {start_paise:number;cash_paise:number;tds_paise:number;receipt_number:string}[];
  const overlap=(from:number,to:number)=>Math.max(0,Math.min(end,to)-Math.max(start,from));
  const funding=issue.origin==='cancellation'?db.prepare(`SELECT d.receipt_number AS receipt,d.cash_applied AS cashPaise,d.tds_applied AS tdsPaise
    FROM billing_payment_decisions d JOIN billing_payment_claims c ON c.id=d.claim_id
    LEFT JOIN billing_payment_reversals v ON v.claim_id=c.id
    WHERE c.obligation_id=? AND c.quote_revision=? AND d.status='verified' AND v.claim_id IS NULL
    ORDER BY d.decided_at,c.id`).all(issue.obligation_id,issue.quote_revision) as {receipt:string;cashPaise:number;tdsPaise:number}[]:sources.map(source=>{
    const cashEnd=source.start_paise+source.cash_paise;
    return {receipt:source.receipt_number,cashPaise:overlap(source.start_paise,cashEnd),tdsPaise:overlap(cashEnd,cashEnd+source.tds_paise)};
  });
  const reservation=db.prepare(`SELECT r.obligation_id,b.auction_id,l.started_at FROM billing_active_reservations r
    JOIN billing_obligations b ON b.id=r.obligation_id LEFT JOIN billing_auction_launches l ON l.obligation_id=r.obligation_id
    WHERE r.issue_id=? AND r.ordinal=?`).get(id,ordinal);
  const refund=db.prepare('SELECT id,status FROM billing_refund_status WHERE issue_id=? AND ordinal=? AND status NOT IN (\'withdrawn\',\'rejected\')').get(id,ordinal);
  const available=!reservation&&!refund&&!db.prepare('SELECT 1 FROM billing_entitlement_invalidations WHERE issue_id=?').get(id);
  const history=db.prepare(`SELECT b.auction_id,r.reserved_at,l.started_at,x.recorded_at AS restored_at
    FROM billing_entitlement_reservations r JOIN billing_obligations b ON b.id=r.obligation_id
    LEFT JOIN billing_auction_launches l ON l.obligation_id=r.obligation_id
    LEFT JOIN billing_entitlement_restorations x ON x.obligation_id=r.obligation_id
    WHERE r.issue_id=? AND r.ordinal=? ORDER BY r.reserved_at,r.obligation_id`).all(id,ordinal);
  const quote=paymentQuote(db,issue.obligation_id,issue.quote_revision,issue.organization_id);
  return {id:id+':'+ordinal,ordinal,unitPaise:issue.unit_paise,reference:issue.reference,quoteRevision:issue.quote_revision,
    issuedAt:issue.issued_at,available,reservation,funding,origin:issue.origin,refund,history,
    canRequestRefund:available&&actor.party==='customer'&&canManagePayment(db,quote,actor)&&funding.some(source=>source.cashPaise>0)};
}
