import {createHash,randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {effectiveBillingContacts} from './billing-contacts.js';
import {companyFeeEligibility} from './fees.js';
import {settingVersion} from './settings-history.js';
import {persistNotification} from '../notifications.js';
import {MAX_PAISE} from './money.js';
import {PaymentError,paymentBalance,paymentQuote} from './payments.js';
import {assertNewCashCommitment,previewCreditDeadline,saveCreditSnapshot} from './auction-finance.js';

const day=86_400_000;
export const quotationTermsVersion='auction-quote-draft-v1';
const tokenTermsVersion='advance-token-quote-v1';
const automaticDraftReason='Automatically prepared from formal procurement submission.';
const quotationTerms=[
  'NexTrade provides the reverse-auction platform and hosting service. The buyer and its suppliers remain responsible for their procurement contracts, specifications, participation and resulting orders.',
  'This quotation covers one auction. Acceptance records the company’s commitment to the quoted service. Acceptance alone does not record payment or authorize an auction to start. Any bank transfer requires independent verification.',
  'Refer to the approved schedule before cancelling. The recorded cutoff applies to eligible pre-start cancellation. A schedule revision does not by itself create a new service fee. Confirmed platform failures may qualify for relief under applicable terms.',
  'Use only current accepted instructions. Expired or superseded quotations are historical. This document is neither a tax invoice nor a payment receipt. Commercial terms remain subject to final professional review before launch.',
];
const tokenTerms=[
  'NexTrade provides advance entitlements for reverse-auction platform and hosting services. Each eligible token covers one eligible auction.',
  'Quotation acceptance records the company’s agreement to the quoted quantity and price. Tokens are issued only upon eligible verified payment. A subsequent fee change does not alter the service covered by a token.',
  'Eligible refunds and restorations follow the applicable cancellation and entitlement terms. Refund eligibility is measured against the original eligible payment attributable to the token, accounting for withholding and previous adjustments.',
  quotationTerms[3],
];
export class QuotationError extends Error {
  constructor(message:string,public status=409){super(message);}
}
type Actor={userId:string;party:'admin'|'customer';org?:string};
type Obligation={id:string;organization_id:string;tender_id:string|null;auction_id:string|null;reference:string|null;token_quantity:number|null;
  auction_title:string|null;tender_title:string|null;request_number:string|null;assignee:string|null;auction_status:string|null;tender_status:string|null;company_name:string};
type Version={revision:number;fee_paise:number;created_at:string;issued_at:number|null;expires_at:number|null;accepted_at:string|null;
  accepted_by:string|null;logo_digest:string|null;snapshot:string};
type Fields=Record<string,string>;
export type QuotationSnapshot={issuer:Fields;customer:Fields;terms:string[];termsVersion:string;cutoff:number;
  preparedBy:string;assignedContact:string;procurementReference:string;title:string;bank?:Fields;historicalBank?:boolean};

export function linkQuotationObligation(db:Database.Database,org:string,tenderId:string|null,auctionId:string|null) {
  if (!db.inTransaction) throw new Error('Link procurement and billing in the same transaction.');
  const row=db.prepare('SELECT id,auction_id FROM billing_obligations WHERE organization_id=? AND (auction_id=? OR tender_id=?)')
    .get(org,auctionId,tenderId) as {id:string;auction_id:string|null}|undefined;
  if (!row) {
    const id=randomUUID();
    db.prepare('INSERT INTO billing_obligations(id,organization_id,tender_id,auction_id) VALUES (?,?,?,?)').run(id,org,tenderId,auctionId);
    return id;
  }
  if (auctionId && row.auction_id===null) db.prepare('UPDATE billing_obligations SET auction_id=? WHERE id=?').run(auctionId,row.id);
  else if (auctionId && row.auction_id!==auctionId) throw new QuotationError('The tender is already linked to another auction.');
  return row.id;
}

const scope=`FROM billing_obligations b JOIN organizations c ON c.id=b.organization_id
  LEFT JOIN auctions a ON a.id=b.auction_id LEFT JOIN tender_requests t ON t.id=b.tender_id
  LEFT JOIN billing_token_purchase_quotes p ON p.obligation_id=b.id
  LEFT JOIN billing_quotation_references r ON r.obligation_id=b.id`;
const fields=`b.id,b.organization_id,b.tender_id,b.auction_id,c.name AS company_name,r.reference,
  a.title AS auction_title,a.status AS auction_status,t.title AS tender_title,t.request_number,
  coalesce(a.responsible_user_id,t.responsible_user_id) AS assignee,t.status AS tender_status,p.quantity AS token_quantity`;

function obligation(db:Database.Database,id:string,actor:Actor) {
  const row=db.prepare(`SELECT ${fields} ${scope} WHERE b.id=? AND (? IS NULL OR b.organization_id=?)`)
    .get(id,actor.org??null,actor.org??null) as Obligation|undefined;
  if (!row || (actor.party==='customer' && !actor.org)) throw new QuotationError('Quotation unavailable.',404);
  return row;
}

function versions(db:Database.Database,id:string) {
  return db.prepare(`SELECT q.revision,q.fee_paise,q.created_at,d.snapshot,d.logo_digest,i.issued_at,i.expires_at,
    x.accepted_at,x.accepted_by FROM billing_quote_versions q JOIN billing_quotation_documents d
    ON d.obligation_id=q.obligation_id AND d.revision=q.revision LEFT JOIN billing_quotation_issues i
    ON i.obligation_id=q.obligation_id AND i.revision=q.revision LEFT JOIN billing_quote_acceptances x
    ON x.obligation_id=q.obligation_id AND x.quote_revision=q.revision WHERE q.obligation_id=? ORDER BY q.revision DESC`).all(id) as Version[];
}

function statusOf(row:Obligation,history:Version[],version:Pick<Version,'revision'|'accepted_at'|'issued_at'|'expires_at'>,now:number) {
  if (version.accepted_at) return history.find(item=>item.accepted_at)?.revision===version.revision?'accepted':'superseded';
  if (row.auction_status==='cancelled'||row.tender_status==='rejected') return 'cancelled';
  if (history[0]?.revision!==version.revision) return 'superseded';
  if (version.issued_at===null) return 'draft';
  return version.expires_at!==null && version.expires_at<=now?'expired':'issued';
}

function contactsFor(db:Database.Database,row:Obligation,actor:Actor) {
  const contacts=effectiveBillingContacts(db,row.organization_id);
  return {contacts,mayAccept:actor.party==='customer' && contacts.some(person=>person.id===actor.userId)};
}

function tenderReady(db:Database.Database,row:Obligation) {
  return !row.tender_id||Boolean(db.prepare(`SELECT 1 FROM tender_requests WHERE id=?
    AND admin_reviewed_version=specification_version AND buyer_approved_version=specification_version`).get(row.tender_id));
}

function preparationBlocker(db:Database.Database,row:Obligation,hasDraft:boolean) {
  if (!db.prepare('SELECT 1 FROM billing_fee_agreements WHERE organization_id=?').get(row.organization_id))
    return 'Agree a company fee before preparing the quotation.';
  const issuer=settingVersion(db,'business');
  const customer=settingVersion(db,'company-profile',row.organization_id);
  if (!issuer||!customer||!JSON.parse(customer.document).address)
    return 'Complete the issuer and customer billing profiles, including the customer billing address.';
  if (JSON.parse(issuer.document).taxStatus!=='gst-unregistered') return 'Review the issuer tax configuration.';
  if (!tenderReady(db,row)) return 'Complete operational review and obtain approval of the current tender specifications.';
  if (!effectiveBillingContacts(db,row.organization_id).length) return 'Designate an active authorized billing contact.';
  if (!settingVersion(db,'bank')) return 'Configure receiving bank instructions before issuing.';
  return hasDraft?'Review and issue the draft.':'Prepare the quotation from the agreed fee and billing profiles.';
}

export function quotationForProcurement(db:Database.Database,actor:Actor,kind:string,source:string) {
  if (kind!=='tender'&&kind!=='auction') throw new QuotationError('Quotation source unavailable.',404);
  if (actor.party==='customer'&&!actor.org) throw new QuotationError('Quotation source unavailable.',404);
  const column=kind==='tender'?'tender_id':'auction_id';
  const row=db.prepare(`SELECT id FROM billing_obligations WHERE ${column}=? AND (? IS NULL OR organization_id=?)`)
    .get(source,actor.org??null,actor.org??null) as {id:string}|undefined;
  if (!row) return null;
  const detail=readQuotation(db,actor,row.id);
  return {id:row.id,reference:detail.row.reference,blocked:detail.blocked,mayAccept:detail.mayAccept,
    currentFeePaise:detail.currentFeePaise,version:detail.versions[0],
    acceptedRevision:detail.versions.find(version=>version.status==='accepted')?.revision};
}

export function quotationCreationRequest(db:Database.Database,userId:string,kind:'tender'|'auction'|'token',key:unknown,payload:unknown) {
  if (key===undefined) return {existing:undefined,record:(_id:string)=>{}};
  if (typeof key!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key))
    throw new QuotationError('Supply a valid request reference.',400);
  const operation=key.toLowerCase();
  const digest=createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const prior=db.prepare(`SELECT result_id,request_digest FROM billing_quotation_creation_requests
    WHERE actor_id=? AND kind=? AND operation_id=?`).get(userId,kind,operation) as {result_id:string;request_digest:string}|undefined;
  if (prior&&prior.request_digest!==digest) throw new QuotationError('This request reference belongs to different submission details.');
  return {existing:prior?.result_id,record:(id:string)=>db.prepare('INSERT INTO billing_quotation_creation_requests VALUES (?,?,?,?,?)')
    .run(userId,kind,operation,digest,id)};
}

export function advanceProcurementQuotation(db:Database.Database,organizationId:string,tenderId:string|null,auctionId:string|null,userId:string) {
  const id=linkQuotationObligation(db,organizationId,tenderId,auctionId);
  const row=obligation(db,id,{party:'admin',userId});
  const latest=versions(db,id)[0];
  const notices:ReturnType<typeof persistNotification>[]=[];
  // Procurement grants only this internal preparation path. The public mutation keeps its role checks.
  const actor={party:'admin',userId} as const;
  let revision=latest?.revision??0;
  if (!latest) {
    try {
      const prepared=changeQuotation(db,actor,id,{action:'draft',revision,operationId:randomUUID(),reason:automaticDraftReason});
      revision=prepared.revision;
      notices.push(...prepared.notices);
    } catch (error) {
      if (error instanceof QuotationError) return notices;
      throw error;
    }
  }
  if (!tenderReady(db,row)||latest?.issued_at!=null||revision!==1) return notices;
  if (latest&&!db.prepare(`SELECT 1 FROM billing_audit_events WHERE obligation_id=? AND action='quotation_draft'
    AND resulting_revision=1 AND reason=?`).get(id,automaticDraftReason)) return notices;
  try {
    const issued=changeQuotation(db,actor,id,{action:'issue',revision,operationId:randomUUID()});
    notices.push(...issued.notices);
  } catch (error) {
    if (!(error instanceof QuotationError)) throw error;
  }
  return notices;
}

export function createTokenQuotation(db:Database.Database,actor:Actor,org:unknown,quantity:unknown,operation:unknown,expectedUnitPrice:unknown) {
  if (actor.party!=='admin') throw new QuotationError('Quotation source unavailable.',404);
  if (typeof org!=='string'||typeof quantity!=='number'||!Number.isSafeInteger(quantity)||quantity<1||operation===undefined)
    throw new QuotationError('Select a company and enter a positive whole number of tokens with a valid request reference.',400);
  return db.transaction(()=>{
    const request=quotationCreationRequest(db,actor.userId,'token',operation,[org,quantity,expectedUnitPrice]);
    if (request.existing) return {id:request.existing,notices:[]};
    if (!db.prepare('SELECT 1 FROM organizations WHERE id=?').get(org)) throw new QuotationError('Company unavailable.',404);
    const id=randomUUID();
    db.prepare('INSERT INTO billing_obligations(id,organization_id) VALUES (?,?)').run(id,org);
    db.prepare('INSERT INTO billing_token_purchase_quotes VALUES (?,?)').run(id,quantity);
    const result=changeQuotation(db,actor,id,{action:'draft',revision:0,operationId:randomUUID(),expectedUnitPrice});
    request.record(id);
    return {id,notices:result.notices};
  }).immediate();
}

export function tokenQuotationCompanies(db:Database.Database,search:string) {
  return db.prepare(`SELECT o.id,o.name,o.email,a.fee_paise AS unitPricePaise FROM organizations o
    JOIN billing_fee_agreements a ON a.organization_id=o.id AND a.revision=(
      SELECT max(revision) FROM billing_fee_agreements WHERE organization_id=o.id)
    WHERE instr(lower(o.name||' '||o.id||' '||coalesce(o.email,'')),?)>0 ORDER BY o.name,o.id LIMIT 51`)
    .all(search.toLowerCase());
}

export function listQuotations(db:Database.Database,actor:Actor,q:string,page:number,filter:string,kind='') {
  if (actor.party==='customer'&&!actor.org) throw new QuotationError('Company unavailable.',404);
  const rows=db.prepare(`WITH candidates AS (
    SELECT ${fields},b.created_at,q.fee_paise AS unitPricePaise,q.fee_paise*coalesce(p.quantity,1) AS feePaise,
      i.issued_at,i.expires_at,
      CASE WHEN x.accepted_at IS NOT NULL THEN 'accepted' WHEN a.status='cancelled' OR t.status='rejected' THEN 'cancelled'
        WHEN d.revision IS NULL THEN 'not_prepared' WHEN i.issued_at IS NULL THEN 'draft'
        WHEN i.expires_at<=@now THEN 'expired' ELSE 'issued' END AS status
    ${scope}
    LEFT JOIN billing_quotation_documents d ON d.obligation_id=b.id AND d.revision=(SELECT max(revision) FROM billing_quotation_documents WHERE obligation_id=b.id)
    LEFT JOIN billing_quote_versions q ON q.obligation_id=b.id AND q.revision=d.revision
    LEFT JOIN billing_quotation_issues i ON i.obligation_id=b.id AND i.revision=d.revision
    LEFT JOIN billing_quote_acceptances x ON x.obligation_id=b.id AND x.quote_revision=d.revision
    WHERE (@org IS NULL OR b.organization_id=@org) AND (r.reference IS NOT NULL OR b.tender_id IS NOT NULL OR b.auction_id IS NOT NULL)
    UNION ALL SELECT 'tender:'||t.id,t.customer_org_id,t.id,NULL,c.name,NULL,NULL,NULL,t.title,t.request_number,
      t.responsible_user_id,t.status,NULL,t.created_at,NULL,NULL,NULL,NULL,'not_prepared'
    FROM tender_requests t JOIN organizations c ON c.id=t.customer_org_id
    WHERE @org IS NULL AND t.status='pending_review' AND NOT EXISTS (SELECT 1 FROM billing_obligations b WHERE b.tender_id=t.id)
    UNION ALL SELECT 'auction:'||a.id,a.customer_org_id,NULL,a.id,c.name,NULL,a.title,a.status,NULL,NULL,
      a.responsible_user_id,NULL,NULL,a.created_at,NULL,NULL,NULL,NULL,'not_prepared'
    FROM auctions a JOIN organizations c ON c.id=a.customer_org_id
    WHERE @org IS NULL AND a.status='scheduled' AND NOT EXISTS (SELECT 1 FROM billing_obligations b WHERE b.auction_id=a.id)
  ) SELECT * FROM candidates WHERE (@filter='' OR status=@filter)
    AND (@kind='' OR (@kind='token')=(token_quantity IS NOT NULL))
    AND instr(lower(company_name||' '||coalesce(auction_title,tender_title,'Advance token purchase')||' '||coalesce(auction_id,request_number,'')||' '||coalesce(reference,'')),@q)>0
    ORDER BY created_at DESC,id LIMIT 21 OFFSET @offset`).all({org:actor.org??null,q:q.toLowerCase(),filter,kind,now:Date.now(),offset:page*20});
  return {more:rows.length>20,rows:rows.slice(0,20)};
}

export function attachQuotationSource(db:Database.Database,actor:Actor,source:unknown) {
  if (actor.party!=='admin'||typeof source!=='string') throw new QuotationError('Quotation source unavailable.',404);
  return db.transaction(()=>{
    const id=source.slice(source.indexOf(':')+1);
    if (source.startsWith('tender:')) {
      const row=db.prepare("SELECT id,customer_org_id,converted_auction_id FROM tender_requests WHERE id=? AND status IN ('pending_review','approved')")
        .get(id) as {id:string;customer_org_id:string;converted_auction_id:string|null}|undefined;
      if (row) return linkQuotationObligation(db,row.customer_org_id,row.id,row.converted_auction_id);
    }
    if (source.startsWith('auction:')) {
      const org=db.prepare("SELECT customer_org_id FROM auctions WHERE id=? AND status='scheduled'").pluck().get(id);
      if (typeof org==='string') {
        const tender=db.prepare('SELECT id FROM tender_requests WHERE customer_org_id=? AND converted_auction_id=?').pluck().get(org,id);
        return linkQuotationObligation(db,org,typeof tender==='string'?tender:null,id);
      }
    }
    throw new QuotationError('Quotation source unavailable.',404);
  }).immediate();
}

export function readQuotation(db:Database.Database,actor:Actor,id:string) {
  const row=obligation(db,id,actor);
  if (actor.party==='customer'&&!row.reference&&!row.tender_id&&!row.auction_id) throw new QuotationError('Quotation unavailable.',404);
  const history=versions(db,id);
  const now=Date.now();
  const closed=row.auction_status==='cancelled'||row.tender_status==='rejected';
  const blocked=!closed&&(!history.length||history[0].issued_at===null)
    ? actor.party==='admin'?preparationBlocker(db,row,Boolean(history.length)): 'NexTrade Operations will prepare or issue the quotation after the required review and billing setup.'
    : null;
  return {row:{...row,status:closed?'cancelled':'available'},blocked,mayAccept:contactsFor(db,row,actor).mayAccept,
    creditPreview:row.token_quantity?null:previewCreditDeadline(db,row.organization_id,now),
    currentFeePaise:db.prepare('SELECT fee_paise FROM billing_fee_agreements WHERE organization_id=? ORDER BY revision DESC LIMIT 1')
      .pluck().get(row.organization_id),
    validityDays:db.prepare('SELECT quotation_validity_days FROM billing_policy_defaults WHERE singleton=1').pluck().get(),
    versions:history.map(({snapshot,...version})=>{
      const {termsVersion,terms}=JSON.parse(snapshot) as QuotationSnapshot;
      return {...version,totalPaise:version.fee_paise*(row.token_quantity??1),status:statusOf(row,history,version,now),termsVersion,terms};
    })};
}

export function readQuotationDocument(db:Database.Database,actor:Actor,id:string,revision:number) {
  const row=obligation(db,id,actor);
  const history=versions(db,id);
  const version=history.find(item=>item.revision===revision);
  if (!version||!row.reference) throw new QuotationError('Quotation unavailable.',404);
  const snapshot=JSON.parse(version.snapshot) as QuotationSnapshot;
  const status=statusOf(row,history,version,Date.now());
  if (status==='accepted' && row.auction_status!=='cancelled' && row.tender_status!=='rejected' &&
      (actor.party==='admin'||contactsFor(db,row,actor).mayAccept)) {
    const bank=db.prepare(`SELECT s.revision,s.document FROM billing_quotation_banks b JOIN billing_setting_versions s ON s.revision=b.bank_version
      WHERE b.obligation_id=? AND b.revision=? AND s.kind='bank'`).get(id,revision) as {revision:number;document:string}|undefined;
    if (bank) {
      snapshot.bank=JSON.parse(bank.document) as Fields;
      const acceptedQuote=paymentQuote(db,id,revision);
      snapshot.historicalBank=bank.revision!==settingVersion(db,'bank')?.revision||
        acceptedQuote.token_covered===1||paymentBalance(db,acceptedQuote).outstanding===0;
    }
  }
  const logo=version.logo_digest?db.prepare('SELECT png FROM billing_logo_assets WHERE digest=?').pluck().get(version.logo_digest) as Buffer|undefined:undefined;
  return {row,version,status,snapshot,logo};
}

type Mutation={action?:unknown;revision?:unknown;operationId?:unknown;validityDays?:unknown;termsVersion?:unknown;acknowledged?:unknown;reason?:unknown;expectedUnitPrice?:unknown};
export function changeQuotation(db:Database.Database,actor:Actor,id:string,input:Mutation,time?:number) {
  const {action,revision,operationId}=input;
  if (typeof operationId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(operationId))
    throw new QuotationError('The operation reference is invalid.',400);
  return db.transaction(()=>{
    const row=obligation(db,id,actor);
    const {contacts,mayAccept}=contactsFor(db,row,actor);
    if (actor.party==='customer'&&(!mayAccept||action!=='accept')) throw new QuotationError('An authorized billing contact must accept this quotation.',403);
    if (actor.party==='admin'&&action==='accept') throw new QuotationError('The customer must accept the quotation.',403);
    const reason=typeof input.reason==='string'?input.reason.trim():'';
    if (reason.length>1000) throw new QuotationError('The reason may contain at most 1,000 characters.',400);
    const digestValues=[id,actor.userId,action,revision,reason,input.validityDays,input.termsVersion,input.acknowledged];
    if (input.expectedUnitPrice!==undefined) digestValues.push(input.expectedUnitPrice);
    const digest=createHash('sha256').update(JSON.stringify(digestValues)).digest('hex');
    const replay=db.prepare('SELECT operation_digest,resulting_revision FROM billing_audit_events WHERE organization_id=? AND operation_id=?')
      .get(row.organization_id,operationId) as {operation_digest:string;resulting_revision:number}|undefined;
    if (replay) {
      if (replay.operation_digest!==digest) throw new QuotationError('This operation reference was already used.');
      return {revision:replay.resulting_revision,notices:[]};
    }
    const now=time??Date.now();
    const history=versions(db,id);
    const latest=history[0];
    if ((revision??0)!==(latest?.revision??0)) throw new QuotationError('The quotation changed. Refresh before continuing.');
    if (row.auction_status==='cancelled'||row.tender_status==='rejected')
      throw new QuotationError('This procurement record is closed for quotation changes.');
    if (['live','extended','ended'].includes(row.auction_status??''))
      throw new QuotationError('Quotation changes are closed once bidding starts.');
    const current=latest?statusOf(row,history,latest,now):null;
    const accepted=history.some(item=>item.accepted_at);
    if (accepted && db.prepare('SELECT 1 FROM billing_payment_claims WHERE obligation_id=? AND closed_at IS NULL').get(id))
      throw new QuotationError('Resolve the pending payment submission before changing the quotation.');
    if (accepted && db.prepare('SELECT 1 FROM billing_ledger_entries WHERE obligation_id=? LIMIT 1').get(id))
      throw new QuotationError('The accepted fee is fixed once settlement begins.');
    if (accepted && (db.prepare('SELECT 1 FROM billing_entitlement_reservations WHERE obligation_id=?').get(id)||
        db.prepare(`SELECT 1 FROM billing_credit_requests r LEFT JOIN billing_credit_decisions d ON d.request_id=r.id
          WHERE r.obligation_id=? AND (d.status IS NULL OR d.status='approved')`).get(id)))
      throw new QuotationError('This quotation already has a token or a pending or approved pay-later arrangement.');
    if (action==='issue'||action==='accept') {
      try {assertNewCashCommitment(db,row.organization_id,now);}
      catch (error) {if (error instanceof PaymentError) throw new QuotationError(error.message,error.status); throw error;}
    }
    const notices:ReturnType<typeof persistNotification>[]=[];
    let next=latest?.revision??0;
    let result:string;
    if (action==='draft') {
      if (accepted&&!reason) throw new QuotationError('Record the reason for proposing a replacement.',400);
      const eligible=companyFeeEligibility(db,row.organization_id,now);
      if (!eligible.cashAndCreditAvailable||!eligible.agreement) throw new QuotationError('This company requires an applicable agreed fee before preparing a quotation.');
      if (row.token_quantity&&input.expectedUnitPrice!==undefined&&input.expectedUnitPrice!==eligible.agreement.fee_paise)
        throw new QuotationError('The agreed unit price changed. Select the company again and review the new total.');
      const issuer=settingVersion(db,'business');
      const customer=settingVersion(db,'company-profile',row.organization_id);
      if (!issuer||!customer) throw new QuotationError('Save the issuer and customer billing profiles before preparing a quotation.');
      const issuerFields=JSON.parse(issuer.document) as Fields, customerFields=JSON.parse(customer.document) as Fields;
      if (issuerFields.taxStatus!=='gst-unregistered') throw new QuotationError('GST charging requires approved accounting configuration.');
      if (!customerFields.address) throw new QuotationError('Save the customer billing address before preparing a quotation.');
      const identity=(userId:string|null)=>userId?db.prepare('SELECT full_name FROM platform_users WHERE id=?').pluck().get(userId) as string|undefined:undefined;
      const cutoff=db.prepare(`SELECT coalesce((SELECT cancellation_cutoff_minutes FROM billing_company_policies WHERE organization_id=?),
        cancellation_cutoff_minutes) FROM billing_policy_defaults WHERE singleton=1`).pluck().get(row.organization_id) as number;
      if (BigInt(eligible.agreement.fee_paise)*BigInt(row.token_quantity??1)>BigInt(MAX_PAISE))
        throw new QuotationError('The quotation total exceeds the supported amount. Reduce the token quantity.',400);
      const snapshot:QuotationSnapshot={issuer:issuerFields,customer:customerFields,
        terms:row.token_quantity?tokenTerms:quotationTerms,termsVersion:row.token_quantity?tokenTermsVersion:quotationTermsVersion,cutoff,
        preparedBy:identity(actor.userId)??'',assignedContact:identity(row.assignee)??'',
        procurementReference:row.auction_id??row.request_number??'',title:row.auction_title??row.tender_title??''};
      if (!row.reference) {
        const number=Number(db.prepare('SELECT coalesce(max(number),0)+1 FROM billing_quotation_references').pluck().get());
        db.prepare('INSERT INTO billing_quotation_references VALUES (?,?,?)').run(number,id,`NTQ-${new Date(now).getUTCFullYear()}-${String(number).padStart(6,'0')}`);
      }
      next=Number(db.prepare('SELECT coalesce(max(revision),0)+1 FROM billing_quote_versions WHERE obligation_id=?').pluck().get(id));
      db.prepare(`INSERT INTO billing_quote_versions(obligation_id,organization_id,revision,fee_paise,fee_agreement_revision,created_by)
        VALUES (?,?,?,?,?,?)`).run(id,row.organization_id,next,eligible.agreement.fee_paise,eligible.agreement.revision,actor.userId);
      db.prepare('INSERT INTO billing_quotation_documents VALUES (?,?,?,?,?)').run(id,next,row.organization_id,JSON.stringify(snapshot),issuer.logo_digest);
      notices.push(...eligible.notices);
      result='draft';
    } else if (action==='issue' && latest && current==='draft') {
      if (!tenderReady(db,row)) throw new QuotationError('Complete operational review and obtain approval of the current tender specifications before issuing.');
      if (!contacts.length) throw new QuotationError('Designate an authorized billing contact before issuing.');
      if (!settingVersion(db,'bank')) throw new QuotationError('Configure receiving bank instructions before issuing.');
      const eligible=companyFeeEligibility(db,row.organization_id,now);
      if (!eligible.cashAndCreditAvailable) throw new QuotationError('New cash quotations are suspended.');
      const agreementRevision=db.prepare('SELECT fee_agreement_revision FROM billing_quote_versions WHERE obligation_id=? AND revision=?').pluck().get(id,next);
      if (eligible.agreement?.revision!==agreementRevision) throw new QuotationError('The agreed fee changed. Prepare a refreshed draft.');
      const days=input.validityDays??db.prepare('SELECT quotation_validity_days FROM billing_policy_defaults WHERE singleton=1').pluck().get();
      if (typeof days!=='number'||!Number.isSafeInteger(days)||days<1||days>50_000_000)
        throw new QuotationError('Enter a valid whole number of days.',400);
      db.prepare('INSERT INTO billing_quotation_issues VALUES (?,?,?,?)').run(id,next,now,now+days*day);
      notices.push(...eligible.notices,persistNotification(db,{recipient_role:'customer',recipient_org_id:row.organization_id,
        recipient_user_ids:contacts.map(person=>person.id),emailRecipients:true,type:'billing_policy_changed',title:'Service quotation ready for review',
        message:'Review the quotation and terms in Billing.',target_url:'/customer/billing/quotations?'+(row.token_quantity?'kind=token&':'')+'quote='+encodeURIComponent(id),reference_id:id}));
      result='issued';
    } else if (action==='accept' && latest && current==='issued') {
      const snapshot=JSON.parse(latest.snapshot) as QuotationSnapshot;
      if (input.acknowledged!==true||input.termsVersion!==snapshot.termsVersion) throw new QuotationError('Review and accept the exact quotation terms.',400);
      const bank=settingVersion(db,'bank');
      if (!bank) throw new QuotationError('The receiving bank instructions must be configured before acceptance.');
      db.prepare('INSERT INTO billing_quote_acceptances VALUES (?,?,?,?,?,?,?)')
        .run(id,row.organization_id,next,actor.userId,new Date(now).toISOString(),snapshot.termsVersion,snapshot.cutoff);
      db.prepare('INSERT INTO billing_quotation_banks VALUES (?,?,?)').run(id,next,bank.revision);
      if (!row.token_quantity) saveCreditSnapshot(db,id,next,row.organization_id,now);
      db.prepare(`UPDATE billing_finance_links SET revoked_at=?,revoke_reason='quotation superseded'
        WHERE obligation_id=? AND quote_revision<>? AND revoked_at IS NULL`).run(now,id,next);
      notices.push(persistNotification(db,{recipient_role:'admin',type:'billing_policy_changed',title:'Service quotation accepted',
        message:'The customer accepted the quotation in Billing.',target_url:'/admin/billing/quotations?'+(row.token_quantity?'kind=token&':'')+'quote='+encodeURIComponent(id),reference_id:id}));
      result='accepted';
    } else throw new QuotationError('This quotation is not available for that action.');
    db.prepare(`INSERT INTO billing_audit_events(organization_id,obligation_id,actor_id,action,previous_state,
      resulting_state,reason,previous_revision,resulting_revision,operation_id,operation_digest)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(row.organization_id,id,actor.userId,'quotation_'+action,current,result,reason,
        latest?.revision??null,next,operationId,digest);
    return {revision:next,notices};
  }).immediate();
}
