import type Database from 'better-sqlite3';
import { effectiveBillingContacts } from './billing-contacts.js';
import { formatPaise, parseRupees } from './money.js';
import { persistNotification } from '../notifications.js';
import { responsibilityCandidates } from '../responsibility.js';
import { settingVersion, settingView } from './settings-history.js';

const day = 86_400_000;
export const feeProtectionMs = 30 * day;
export const feeCycleMs = feeProtectionMs + 10 * day;
export const feeTermsVersion = 'company-fee-draft-v1';
export const feeTerms = `Draft company fee terms for isolated verification. Commercial launch and publication require legal and accounting review.

NexTrade facilitates corporate reverse auctions. Suppliers and buyers make their own procurement contracts and remain responsible for their specifications, supplier participation and resulting orders. Authorized employees must protect their accounts and share invitation links only with their intended recipients.

This agreement sets a flat INR service fee per auction. It creates no auction debt by itself. A separate quotation and authorization will be required. NexTrade cannot unilaterally impose a revised fee. After 30 days of protection there is a 10-day revision window. A window with no proposal renews the existing fee. An open proposal retains its response deadline. Failed negotiations do not automatically suspend commercial access. Explicit fee suspension affects future cash or credit commitments and preserves existing authorized commitments and eligible passes.

The separate auction quotation will describe payment deadlines, verified bank transfer, withholding, cancellation eligibility and the service-specific terms before commitment. Payments and refunds require independently verified transfers. An eligible pass is a company entitlement to one auction, with no expiry. Late cancellation or no bids do not automatically entitle the company to a refund. Confirmed platform failures may qualify for relief.

NexTrade stores company contacts, operational records and agreement history for service delivery and accountability. Access is restricted by role, company and assignment. Contact NexTrade Operations about a disputed entry, interruption, privacy request or service complaint. Provider identity, formal dispute terms, retention and support commitments remain subject to review before commercial launch.`;

export class FeeError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}

type Actor = { userId: string; party: 'admin' | 'customer' };
type Offer = { id: number; party: Actor['party']; actor_id: string; fee_paise: number; status: string;
  deadline: number; terms_version: string; reason: string; created_at: number };
type Agreement = { revision: number; fee_paise: number; effective_at: string; terms_version: string };
type Cycle = { started_at: number; agreement_revision: number };
type Notice = ReturnType<typeof persistNotification>;

function event(db: Database.Database, org: string, action: string, now: number, details: {
  actor?: string; offer?: number; revision?: number; reason?: string; operation?: string; request?: string;
} = {}) {
  return Number(db.prepare(`INSERT INTO billing_fee_events
    (organization_id,action,recorded_at,actor_id,offer_id,agreement_revision,reason,operation_id,request)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(org,action,now,details.actor??null,details.offer??null,details.revision??null,
      details.reason??'',details.operation??null,details.request??null).lastInsertRowid);
}

function notify(db: Database.Database, org: string, key: string, title: string, audience: 'admin' | 'contacts' | 'company') {
  const admin = audience === 'admin';
  return persistNotification(db, {
    recipient_role: admin ? 'admin' : 'customer', recipient_org_id: admin ? null : org,
    recipient_user_ids: audience === 'contacts' ? effectiveBillingContacts(db,org).map(contact=>contact.id) : undefined,
    emailRecipients: !admin, type: 'billing_policy_changed', title,
    message: admin ? 'Review this company in Fee Agreements.' : 'Review your company’s fee agreement and activity in Billing.',
    target_url: admin ? '/admin/billing/fees?company='+encodeURIComponent(org) : '/customer/billing',
    reference_id: org, dedupeKey: 'fee:'+org+':'+key+':'+audience,
  });
}

function evaluate(db: Database.Database, org: string, now: number, notices: Notice[]) {
  const agreement = db.prepare('SELECT * FROM billing_fee_agreements WHERE organization_id=? ORDER BY revision DESC LIMIT 1')
    .get(org) as Agreement | undefined;
  let cycle = db.prepare('SELECT * FROM billing_fee_cycles WHERE organization_id=? ORDER BY started_at DESC LIMIT 1')
    .get(org) as Cycle | undefined;
  let pending = db.prepare("SELECT * FROM billing_fee_offers WHERE organization_id=? AND status='pending'").get(org) as Offer | undefined;
  if (pending && pending.deadline <= now) {
    db.prepare("UPDATE billing_fee_offers SET status='expired' WHERE id=?").run(pending.id);
    const id = event(db,org,'expired',pending.deadline,{offer:pending.id});
    notices.push(notify(db,org,String(id),'Fee offer expired','admin'),notify(db,org,String(id),'Fee offer expired','contacts'));
    pending = undefined;
  }
  const proposed = Boolean(cycle && db.prepare('SELECT 1 FROM billing_fee_offers WHERE organization_id=? AND cycle_started_at=? LIMIT 1')
    .get(org,cycle.started_at));
  while (cycle && !proposed && now >= cycle.started_at + feeCycleMs) {
    const next: number = cycle.started_at + feeCycleMs;
    db.prepare("INSERT INTO billing_fee_cycles VALUES (?,?,?,'automatic')").run(org,next,cycle.agreement_revision);
    const id = event(db,org,'automatic_renewal',next,{revision:cycle.agreement_revision});
    notices.push(notify(db,org,String(id),'Existing company fee renewed','company'));
    cycle = { ...cycle, started_at: next };
  }
  const suspended = Boolean(cycle && db.prepare(`SELECT 1 FROM billing_fee_events WHERE organization_id=?
    AND action='suspend' AND recorded_at>? AND agreement_revision=? LIMIT 1`).get(org,cycle.started_at,cycle.agreement_revision));
  const protectionEnds = cycle ? cycle.started_at + feeProtectionMs : null;
  const windowEnds = cycle ? cycle.started_at + feeCycleMs : null;
  const phase = !agreement ? 'initial' : suspended ? 'suspended' : protectionEnds !== null && now < protectionEnds ? 'protected' :
    windowEnds !== null && now < windowEnds ? 'revision_window' : pending ? 'awaiting_response' : 'resolution_required';
  if (cycle && !suspended && windowEnds !== null && protectionEnds !== null) {
    if (now >= protectionEnds-day && now < protectionEnds) notices.push(notify(db,org,'protection:'+cycle.started_at,'Fee protection ends within one day','contacts'));
    if (now >= protectionEnds && now < windowEnds) notices.push(notify(db,org,'window:'+cycle.started_at,'Fee revision window is open','contacts'));
    if (phase === 'resolution_required') notices.push(notify(db,org,'resolution:'+cycle.started_at,'Fee negotiation requires resolution','admin'));
  }
  if (pending && pending.deadline-now <= day) {
    notices.push(notify(db,org,'deadline:'+pending.id,'Fee offer response due within one day',pending.party==='admin'?'contacts':'admin'));
  }
  return { agreement, cycle, pending, protectionEnds, windowEnds, phase, proposed };
}

export function evaluateCompanyFees(db: Database.Database, org: string, now = Date.now()) {
  const notices: Notice[] = [];
  const state = db.transaction(()=>evaluate(db,org,now,notices)).immediate();
  return { state, notices };
}

export function companyFeeEligibility(db: Database.Database, org: string, now = Date.now()) {
  const {state,notices} = evaluateCompanyFees(db,org,now);
  return {agreement:state.agreement, cashAndCreditAvailable:Boolean(state.agreement) && state.phase!=='suspended',notices};
}

export function readFeeAccount(db: Database.Database, org: string, actor: Actor, page: number, search = '') {
  const now = Date.now();
  const company = db.prepare('SELECT id,name FROM organizations WHERE id=?').get(org);
  if (!company) throw new FeeError('Company unavailable.',404);
  const { state, notices } = evaluateCompanyFees(db,org,now);
  const contacts = effectiveBillingContacts(db,org);
  const terms = db.prepare('SELECT content FROM billing_fee_terms WHERE version=?').pluck().get(feeTermsVersion) as string | undefined;
  const isContact = contacts.some(contact=>contact.id===actor.userId);
  const canAct = actor.party==='admin' || isContact;
  const issuer = settingView(settingVersion(db,'business')).values;
  const latestOffer = db.prepare('SELECT status,party FROM billing_fee_offers WHERE organization_id=? ORDER BY id DESC LIMIT 1').get(org);
  const history = {org, search:search.toLowerCase(), offset:page*20};
  const details = canAct || state.agreement ? {
    pending: state.pending && db.prepare(`SELECT o.*,prior.fee_paise AS previous_fee_paise FROM billing_fee_offers o
      LEFT JOIN billing_fee_offers prior ON prior.organization_id=o.organization_id AND prior.id=o.previous_id
      WHERE o.organization_id=? AND o.id=?`).get(org,state.pending.id),
    offers: db.prepare(`SELECT o.*,u.full_name AS actor_name,prior.fee_paise AS previous_fee_paise
      FROM billing_fee_offers o JOIN platform_users u ON u.id=o.actor_id
      LEFT JOIN billing_fee_offers prior ON prior.organization_id=o.organization_id AND prior.id=o.previous_id
      WHERE o.organization_id=@org AND instr(lower(coalesce(u.full_name,'')||' '||o.party||' '||
        CASE WHEN o.party='admin' THEN 'NexTrade proposal' ELSE 'Company counteroffer' END||' '||
        o.status||' '||o.reason||' '||printf('%lld.%02lld',o.fee_paise / 100,o.fee_paise % 100)||' '||o.fee_paise),@search)>0
      ORDER BY o.id DESC LIMIT 21 OFFSET @offset`).all(history),
    events: db.prepare(`SELECT e.id,e.action,e.offer_id,e.agreement_revision,e.reason,e.recorded_at,u.full_name AS actor_name
      FROM billing_fee_events e LEFT JOIN platform_users u ON u.id=e.actor_id WHERE e.organization_id=@org
        AND instr(lower(coalesce(u.full_name,'')||' '||replace(e.action,'_',' ')||' '||e.reason||' '||coalesce(e.agreement_revision,'')),@search)>0
      ORDER BY e.id DESC LIMIT 21 OFFSET @offset`).all(history),
    agreements: db.prepare(`SELECT a.revision,a.fee_paise,a.effective_at,a.terms_version,u.full_name AS accepting_contact,
      prev.fee_paise AS previous_fee_paise
      FROM billing_fee_agreements a JOIN platform_users u ON u.id=a.accepted_by
      LEFT JOIN billing_fee_agreements prev ON prev.organization_id=a.organization_id AND prev.revision=a.revision-1
      WHERE a.organization_id=@org AND instr(lower('Version '||a.revision||' '||coalesce(u.full_name,'')||' '||
        a.terms_version||' '||printf('%lld.%02lld',a.fee_paise / 100,a.fee_paise % 100)||' '||a.fee_paise),@search)>0
      ORDER BY a.revision DESC LIMIT 21 OFFSET @offset`).all(history),
  } : {};
  return { notices, data: { company, agreement: state.agreement, phase: state.phase, protectionEnds: state.protectionEnds,
    windowEnds: state.windowEnds, now, canAct, isContact, latestOffer,
    activated:actor.party==='customer' || responsibilityCandidates(db,org).length>0,
    activeContacts:contacts.map(contact=>({name:contact.full_name || contact.email,email:contact.email,self:actor.userId===contact.id})),
    supportEmail:typeof issuer?.email==='string' ? issuer.email : null,
    supportPhone:typeof issuer?.phone==='string' ? issuer.phone : null,
    contactReady: contacts.length>0, termsVersion:feeTermsVersion, terms:terms ?? feeTerms,
    historyVersion:db.prepare('SELECT coalesce(max(id),0) FROM billing_fee_events WHERE organization_id=?').pluck().get(org),
    defaultFee: actor.party==='admin' ? db.prepare('SELECT proposed_fee_paise FROM billing_policy_defaults WHERE singleton=1').pluck().get() : null,
    ...details } };
}

type FeeMutation = { action?: unknown; offerId?: unknown; operationId?: unknown; amount?: unknown; reason?: unknown;
  termsVersion?: unknown; acknowledged?: unknown; responseDays?: unknown; historyVersion?: unknown };

export function changeFee(db: Database.Database, org: string, actor: Actor, input: FeeMutation, observedTime?: number) {
  const { action, offerId, operationId } = input;
  if (typeof operationId !== 'string' || !/^[a-f0-9-]{36}$/i.test(operationId)) throw new FeeError('Operation ID is required.',400);
  const reason = typeof input.reason==='string' ? input.reason.trim() : '';
  if (reason.length>1000) throw new FeeError('Use at most 1,000 characters for the reason.',400);
  const request = JSON.stringify([action,offerId,input.amount,reason,input.termsVersion,input.acknowledged,input.responseDays,input.historyVersion]);
  const notices: Notice[] = [];
  const result = db.transaction(()=>{
    const now = observedTime ?? Date.now();
    if (!db.prepare('SELECT 1 FROM organizations WHERE id=?').get(org)) throw new FeeError('Company unavailable.',404);
    const contacts = effectiveBillingContacts(db,org);
    if (actor.party==='customer' && !contacts.some(contact=>contact.id===actor.userId)) throw new FeeError('Only authorized billing contacts may respond.',403);
    const saved = db.prepare('SELECT id,organization_id,actor_id,request FROM billing_fee_events WHERE operation_id=?').get(operationId) as
      {id:number;organization_id:string;actor_id:string;request:string} | undefined;
    if (saved) {
      if (saved.organization_id!==org || saved.actor_id!==actor.userId || saved.request!==request) throw new FeeError('Operation ID already used.');
      return saved.id;
    }
    const state = evaluate(db,org,now,notices);
    const currentVersion = db.prepare('SELECT coalesce(max(id),0) FROM billing_fee_events WHERE organization_id=?').pluck().get(org);
    if (input.historyVersion!==currentVersion) throw new FeeError('Company fee activity has changed. Refresh before responding.');
    const pending = state.pending;
    const responding = action==='accept' || action==='reject' || action==='counter';
    if (responding && (!pending || offerId!==pending.id || pending.party===actor.party)) throw new FeeError('This offer is no longer available for your response.');
    const requireTerms = () => {
      if (input.acknowledged!==true || input.termsVersion!==feeTermsVersion) throw new FeeError('Review and confirm the applicable terms.',400);
    };
    const context = { actor:actor.userId, reason, operation:operationId, request };
    db.prepare('INSERT OR IGNORE INTO billing_fee_terms VALUES (?,?)').run(feeTermsVersion,feeTerms);
    if (action==='propose' || action==='counter') {
      if (action==='propose' && (actor.party!=='admin' || pending || !['initial','revision_window'].includes(state.phase)))
        throw new FeeError('A new fee proposal is unavailable in the current state.');
      if (action==='propose' && !contacts.length) throw new FeeError('Designate an active authorized billing contact first.');
      let amount: number;
      try { amount = parseRupees(input.amount,{positive:true}); }
      catch { throw new FeeError('Enter a positive fee in INR with at most two decimal places.',400); }
      if (state.agreement && amount>state.agreement.fee_paise && !reason) throw new FeeError('Explain the proposed increase.',400);
      if (actor.party==='customer') requireTerms();
      const days = input.responseDays ?? 7;
      if (typeof days!=='number' || !Number.isSafeInteger(days) || days<1 || days>365 || (actor.party==='customer' && days!==7))
        throw new FeeError('Use a whole response period from 1 to 365 days. Customer counteroffers have seven days.',400);
      if (pending) db.prepare("UPDATE billing_fee_offers SET status='superseded' WHERE id=?").run(pending.id);
      const offer = Number(db.prepare(`INSERT INTO billing_fee_offers
        (organization_id,cycle_started_at,previous_id,party,actor_id,fee_paise,reason,created_at,deadline,terms_version)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(org,state.cycle?.started_at??null,pending?.id??null,actor.party,actor.userId,
          amount,reason,now,now+days*day,feeTermsVersion).lastInsertRowid);
      const id = event(db,org,action,now,{...context,offer});
      notices.push(notify(db,org,String(id),actor.party==='admin'?'Company fee proposal received':'Customer fee counteroffer received',
        actor.party==='admin'?'contacts':'admin'));
      return id;
    }
    if (action==='accept' && pending) {
      if (pending.terms_version!==feeTermsVersion) throw new FeeError('Terms changed. A revised offer is required.');
      const contact = actor.party==='customer' ? actor.userId : pending.actor_id;
      if (actor.party==='customer') requireTerms();
      if (!contacts.some(member=>member.id===contact)) throw new FeeError('The proposing billing contact no longer has authority.');
      const revision = (state.agreement?.revision??0)+1;
      const time = new Date(now).toISOString();
      db.prepare('INSERT INTO billing_fee_agreements VALUES (?,?,?,?,?,?,?)').run(org,revision,pending.fee_paise,contact,time,time,feeTermsVersion);
      db.prepare(`INSERT INTO billing_fee_confirmation_snapshots (organization_id,agreement_revision,company_name,issuer_revision)
        SELECT id,?,name,? FROM organizations WHERE id=?`).run(revision,settingVersion(db,'business')?.revision??null,org);
      db.prepare("INSERT INTO billing_fee_cycles VALUES (?,?,?,'acceptance')").run(org,now,revision);
      db.prepare("UPDATE billing_fee_offers SET status='accepted' WHERE id=?").run(pending.id);
      const id = event(db,org,action,now,{...context,offer:pending.id,revision});
      notices.push(notify(db,org,String(id),'Company fee agreed at '+formatPaise(pending.fee_paise),'company'),
        notify(db,org,String(id),'Company fee agreement accepted','admin'));
      return id;
    }
    if (action==='reject' && pending) {
      db.prepare("UPDATE billing_fee_offers SET status='rejected' WHERE id=?").run(pending.id);
      const id = event(db,org,action,now,{...context,offer:pending.id});
      notices.push(notify(db,org,String(id),'Company fee proposal rejected',actor.party==='admin'?'contacts':'admin'));
      return id;
    }
    if (action==='renew' || action==='suspend') {
      if (actor.party!=='admin' || !state.agreement || !reason ||
          !(state.phase==='resolution_required' || (action==='renew' && state.phase==='suspended')))
        throw new FeeError('Resolution requires a failed negotiation and a recorded reason.');
      const revision = state.agreement.revision;
      if (action==='renew') db.prepare("INSERT INTO billing_fee_cycles VALUES (?,?,?,'resolution')").run(org,now,revision);
      const id = event(db,org,action,now,{...context,revision});
      notices.push(notify(db,org,String(id),action==='renew'?'Existing company fee renewed':'Future cash and credit commitments suspended','company'));
      return id;
    }
    throw new FeeError('Unknown fee action.',400);
  }).immediate();
  return { result, notices };
}
