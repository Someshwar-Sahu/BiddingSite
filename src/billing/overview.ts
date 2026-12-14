import type Database from 'better-sqlite3';
import {approvedPaymentDeadline,dashboardCreditPositions,financialPolicy} from './auction-finance.js';
import {effectiveBillingContacts} from './billing-contacts.js';
import {billingPaymentPositions,canManagePayment,paymentCompany,type PaymentActor} from './payments.js';
import {listQuotations} from './quotations.js';

const scope=(column:string)=>`(@ids IS NULL OR ${column} IN (SELECT value FROM json_each(@ids)))`;
const moneyKeys=['outstanding','verifiedCash','verifiedTds','cashApplied','tdsApplied','excessCash','unallocatedCash','refundedCash',
  'purchased','passes','reserved','consumed','refundLocked','refundedTokens'] as const;
function totals() {
  return {outstanding:0n,verifiedCash:0n,verifiedTds:0n,cashApplied:0n,tdsApplied:0n,excessCash:0n,unallocatedCash:0n,
    refundedCash:0n,purchased:0n,passes:0n,reserved:0n,consumed:0n,refundLocked:0n,refundedTokens:0n,
    pendingPayments:0,pendingCredit:0,pendingRefunds:0,processingRefunds:0,approvedRefunds:0,holds:0,adminFee:0,overdue:0,reconcile:0};
}
type Totals=ReturnType<typeof totals>;
const serialize=(value:Totals)=>({...value,outstanding:String(value.outstanding),verifiedCash:String(value.verifiedCash),
  verifiedTds:String(value.verifiedTds),cashApplied:String(value.cashApplied),tdsApplied:String(value.tdsApplied),
  excessCash:String(value.excessCash),unallocatedCash:String(value.unallocatedCash),refundedCash:String(value.refundedCash),
  purchased:String(value.purchased),passes:String(value.passes),reserved:String(value.reserved),consumed:String(value.consumed),
  refundLocked:String(value.refundLocked),refundedTokens:String(value.refundedTokens)});

function readPortfolio(db:Database.Database,ids:string[]|null,now:number) {
  const bindings={ids:ids===null?null:JSON.stringify(ids),now};
  const companies=new Map<string,Totals>();
  function get(id:string) {
    let value=companies.get(id);
    if (!value) {value=totals();companies.set(id,value);}
    return value;
  }
  const payments=billingPaymentPositions(db,ids);
  const credit=dashboardCreditPositions(db,ids,payments,now);
  for (const row of payments) {
    const target=get(row.organization_id);
    target.outstanding+=BigInt(row.outstanding);
    target.cashApplied+=BigInt(row.cash);
    target.tdsApplied+=BigInt(row.tds);
    target.excessCash+=BigInt(row.excess);
    if (row.excess>0) target.reconcile++;
  }
  for (const [id,overdue] of credit.overdue) get(id).overdue=overdue.size;

  const activity=db.prepare(`SELECT l.organization_id,l.kind,l.amount_paise FROM billing_ledger_entries l
    WHERE ${scope('l.organization_id')} AND l.kind IN ('cash_received','tds_verified','refund_paid')
      AND NOT EXISTS (SELECT 1 FROM billing_ledger_entries r WHERE r.reverses_id=l.id)
    UNION ALL SELECT organization_id,'unallocated',amount_paise FROM billing_unallocated_credits WHERE ${scope('organization_id')}`)
    .iterate({ids:bindings.ids}) as Iterable<{organization_id:string;kind:string;amount_paise:number}>;
  for (const row of activity) {
    const target=get(row.organization_id),amount=BigInt(row.amount_paise);
    switch (row.kind) {
      case 'cash_received':target.verifiedCash+=amount;break;
      case 'tds_verified':target.verifiedTds+=amount;break;
      case 'refund_paid':target.refundedCash+=amount;break;
      case 'unallocated':target.verifiedCash+=amount;target.unallocatedCash+=amount;target.reconcile++;break;
    }
  }
  const entitlements=db.prepare(`WITH allocated AS (
      SELECT r.issue_id,count(*) AS used,count(l.auction_id) AS consumed FROM billing_active_reservations r
      LEFT JOIN billing_auction_launches l ON l.obligation_id=r.obligation_id AND l.mechanism='token'
      WHERE ${scope('r.organization_id')} GROUP BY r.issue_id
    ), blocked AS (
      SELECT issue_id,count(*) FILTER(WHERE status<>'completed') AS held,count(*) FILTER(WHERE status='completed') AS refunded
      FROM billing_refund_status WHERE issue_id IS NOT NULL AND status NOT IN ('rejected','withdrawn')
        AND ${scope('organization_id')} GROUP BY issue_id
    ) SELECT e.organization_id,e.quantity,e.origin,coalesce(a.used,0) AS used,coalesce(a.consumed,0) AS consumed,
      coalesce(b.held,0) AS held,coalesce(b.refunded,0) AS refunded FROM billing_entitlements e
    LEFT JOIN allocated a ON a.issue_id=e.id LEFT JOIN blocked b ON b.issue_id=e.id
    WHERE ${scope('e.organization_id')} AND NOT EXISTS(SELECT 1 FROM billing_entitlement_invalidations i WHERE i.issue_id=e.id)`)
    .iterate({ids:bindings.ids}) as Iterable<{organization_id:string;quantity:number;origin:string;used:number;consumed:number;held:number;refunded:number}>;
  for (const row of entitlements) {
    const target=get(row.organization_id);
    target[row.origin==='purchase'?'purchased':'passes']+=BigInt(row.quantity-row.used-row.held-row.refunded);
    target.reserved+=BigInt(row.used-row.consumed);
    target.consumed+=BigInt(row.consumed);
    target.refundLocked+=BigInt(row.held);
    target.refundedTokens+=BigInt(row.refunded);
  }
  const counts=db.prepare(`SELECT organization_id,'pendingPayments' AS kind,count(*) AS total FROM billing_payment_claims
      WHERE closed_at IS NULL AND ${scope('organization_id')} GROUP BY organization_id
    UNION ALL SELECT r.organization_id,'pendingCredit',count(*) FROM billing_credit_requests r
      WHERE ${scope('r.organization_id')} AND NOT EXISTS(SELECT 1 FROM billing_credit_decisions d WHERE d.request_id=r.id) GROUP BY r.organization_id
    UNION ALL SELECT organization_id,CASE status WHEN 'requested' THEN 'pendingRefunds' WHEN 'approved' THEN 'approvedRefunds'
      ELSE 'processingRefunds' END,count(*) FROM billing_refund_status WHERE status IN ('requested','approved','processing')
      AND ${scope('organization_id')} GROUP BY organization_id,status
    UNION ALL SELECT a.customer_org_id,'holds',count(*) FROM billing_auction_holds h JOIN auctions a ON a.id=h.auction_id
      WHERE a.status='scheduled' AND a.scheduled_start=h.schedule AND a.customer_org_id IS NOT NULL
      AND ${scope('a.customer_org_id')} GROUP BY a.customer_org_id
    UNION ALL SELECT organization_id,'adminFee',count(*) FROM billing_fee_offers WHERE party='customer' AND status='pending'
      AND deadline>@now AND ${scope('organization_id')} GROUP BY organization_id`).all(bindings) as
    {organization_id:string;kind:'pendingPayments'|'pendingCredit'|'pendingRefunds'|'approvedRefunds'|'processingRefunds'|'holds'|'adminFee';total:number}[];
  for (const row of counts) get(row.organization_id)[row.kind]+=row.total;
  return {companies,payments,credit};
}

const commercial=`SELECT o.id,o.name,o.email,fee.fee_paise AS fee,
  coalesce(policy.unpaid_auction_limit,defaults.unpaid_auction_limit) AS capacity,
  coalesce(policy.pay_later_days,defaults.pay_later_days) AS days,
  CASE WHEN fee.revision IS NULL THEN 'initial' WHEN EXISTS(SELECT 1 FROM billing_fee_events e WHERE e.organization_id=o.id
    AND e.agreement_revision=cycle.agreement_revision AND e.recorded_at>cycle.started_at AND e.action='suspend') THEN 'suspended'
    ELSE 'active' END AS commercialStatus
  FROM organizations o JOIN billing_policy_defaults defaults ON defaults.singleton=1
  LEFT JOIN billing_company_policies policy ON policy.organization_id=o.id
  LEFT JOIN billing_fee_agreements fee ON fee.organization_id=o.id
    AND fee.revision=(SELECT max(f.revision) FROM billing_fee_agreements f WHERE f.organization_id=o.id)
  LEFT JOIN billing_fee_cycles cycle ON cycle.organization_id=o.id
    AND cycle.started_at=(SELECT max(c.started_at) FROM billing_fee_cycles c WHERE c.organization_id=o.id)`;
type Company={id:string;name:string;email:string;fee:number|null;capacity:number;days:number|null;commercialStatus:string};

export function listBillingCompanies(db:Database.Database,query:string,filter:string,page:number,attention:string) {
  return db.transaction(()=>{
    const rows=db.prepare(`WITH companies AS (${commercial}) SELECT * FROM companies c
      WHERE instr(lower(name||' '||coalesce(email,'')||' '||id),@q)>0 AND (@filter='' OR commercialStatus=@filter)
      AND (@attention='' OR EXISTS(SELECT 1 FROM billing_unallocated_credits u WHERE u.organization_id=c.id)
        OR EXISTS(SELECT 1 FROM billing_payment_claims p JOIN billing_payment_decisions d ON d.claim_id=p.id
          WHERE p.organization_id=c.id AND d.status='verified' AND d.excess>0
          AND NOT EXISTS(SELECT 1 FROM billing_payment_reversals r WHERE r.claim_id=p.id)))
      ORDER BY name COLLATE NOCASE,id LIMIT 21 OFFSET @offset`).all({q:query.toLowerCase(),filter,attention,offset:page*20}) as Company[];
    const visible=rows.slice(0,20);
    const portfolio=readPortfolio(db,visible.map(row=>row.id),Date.now());
    const used=new Map<string,number>();
    for (const row of portfolio.credit.open) used.set(row.organization_id,(used.get(row.organization_id)??0)+1);
    return {more:rows.length>20,rows:visible.map(company=>({...company,...serialize(portfolio.companies.get(company.id)??totals()),
      creditUsed:used.get(company.id)??0,creditAvailable:Math.max(0,company.capacity-(used.get(company.id)??0))}))};
  })();
}

type Activity={kind:string;reference:string;id:string;revision:number|null;at:number;amountPaise:number|null};
type OverviewAction={label:string;reference:string;to:string;title:string;status:string;amountPaise:number|null;deadline:number|null};
function recentCompanyActivity(db:Database.Database,org:string) {
  return db.prepare(`WITH activity AS (
      SELECT 'Quotation issued' AS kind,ref.reference,b.id,i.revision,i.issued_at AS at,NULL AS amountPaise
        FROM billing_quotation_issues i JOIN billing_obligations b ON b.id=i.obligation_id
        JOIN billing_quotation_references ref ON ref.obligation_id=b.id WHERE b.organization_id=@org
      UNION ALL SELECT 'Quotation accepted',ref.reference,a.obligation_id,a.quote_revision,unixepoch(a.accepted_at)*1000,NULL
        FROM billing_quote_acceptances a JOIN billing_quotation_references ref ON ref.obligation_id=a.obligation_id WHERE a.organization_id=@org
      UNION ALL SELECT 'Payment submitted',ref.reference,c.obligation_id,c.quote_revision,c.submitted_at,c.reported_paise
        FROM billing_payment_claims c JOIN billing_quotation_references ref ON ref.obligation_id=c.obligation_id WHERE c.organization_id=@org
      UNION ALL SELECT 'Pay-later request submitted',ref.reference,r.obligation_id,r.quote_revision,r.requested_at,NULL
        FROM billing_credit_requests r JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id WHERE r.organization_id=@org
      UNION ALL SELECT 'Pay-later request '||d.status,ref.reference,r.obligation_id,r.quote_revision,d.decided_at,NULL
        FROM billing_credit_decisions d JOIN billing_credit_requests r ON r.id=d.request_id
        JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id WHERE r.organization_id=@org
      UNION ALL SELECT CASE WHEN v.claim_id IS NOT NULL THEN 'Payment reversed' WHEN d.status='verified' THEN 'Payment verified'
        ELSE 'Payment rejected' END,ref.reference,c.obligation_id,c.quote_revision,coalesce(v.reversed_at,d.decided_at),
        CASE WHEN v.claim_id IS NULL AND d.status='verified' THEN cash.amount_paise END
        FROM billing_payment_decisions d JOIN billing_payment_claims c ON c.id=d.claim_id
        LEFT JOIN billing_payment_reversals v ON v.claim_id=c.id JOIN billing_quotation_references ref ON ref.obligation_id=c.obligation_id
        LEFT JOIN billing_ledger_entries cash ON cash.id=d.cash_entry
        WHERE c.organization_id=@org
      UNION ALL SELECT CASE e.origin WHEN 'purchase' THEN 'Tokens issued' ELSE 'Auction Pass issued' END,
        ref.reference,e.id,NULL,e.issued_at,NULL FROM billing_entitlements e
        JOIN billing_quotation_references ref ON ref.obligation_id=e.obligation_id WHERE e.organization_id=@org
      UNION ALL SELECT 'Token reserved',ref.reference,r.obligation_id,r.quote_revision,r.reserved_at,NULL
        FROM billing_entitlement_reservations r JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id
        WHERE r.organization_id=@org
      UNION ALL SELECT 'Token consumed',ref.reference,l.obligation_id,l.quote_revision,l.started_at,NULL
        FROM billing_auction_launches l JOIN billing_quotation_references ref ON ref.obligation_id=l.obligation_id
        WHERE l.organization_id=@org AND l.mechanism='token'
      UNION ALL SELECT 'Token restored',ref.reference,r.obligation_id,r.quote_revision,s.recorded_at,NULL
        FROM billing_entitlement_restorations s JOIN billing_entitlement_reservations r ON r.obligation_id=s.obligation_id
        JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id WHERE r.organization_id=@org
      UNION ALL SELECT CASE r.status WHEN 'completed' THEN 'Refund completed' ELSE 'Refund updated' END,
        ref.reference,r.id,NULL,r.updated_at,CASE WHEN r.status='completed' THEN r.cash_paise END FROM billing_refund_status r
        JOIN billing_quotation_references ref ON ref.obligation_id=r.obligation_id WHERE r.organization_id=@org
      UNION ALL SELECT 'Company fee agreement updated','Fee agreement',organization_id,NULL,unixepoch(accepted_at)*1000,fee_paise
        FROM billing_fee_agreements WHERE organization_id=@org
    ) SELECT * FROM activity WHERE at IS NOT NULL ORDER BY at DESC,kind,id LIMIT 8`).all({org}) as Activity[];
}

export function readBillingOverview(db:Database.Database,actor:PaymentActor,companyId?:string) {
  return db.transaction(()=>{
    const now=Date.now(),org=actor.party==='customer'?actor.org:companyId;
    const company=org?paymentCompany(db,org):null;
    const detail=org?db.prepare(commercial+' WHERE o.id=?').get(org) as Company:undefined;
    const portfolio=readPortfolio(db,org?[org]:null,now);
    const total=totals();
    for (const row of portfolio.companies.values()) {
      for (const key of moneyKeys) total[key]+=row[key];
      total.pendingPayments+=row.pendingPayments;total.pendingCredit+=row.pendingCredit;
      total.pendingRefunds+=row.pendingRefunds;total.approvedRefunds+=row.approvedRefunds;total.processingRefunds+=row.processingRefunds;
      total.holds+=row.holds;total.adminFee+=row.adminFee;total.overdue+=row.overdue;total.reconcile+=row.reconcile;
    }
    const policy=org?financialPolicy(db,org):null;
    const open=org?portfolio.credit.open:[];
    const credit=policy?{enabled:policy.capacity>0&&Boolean(policy.days),used:open.length,available:Math.max(0,policy.capacity-open.length),
      grace:open.some(row=>row.state==='grace'),deadlines:open.slice().sort((a,b)=>a.deadline-b.deadline).slice(0,5)
        .map(row=>({id:row.obligation_id,revision:row.quote_revision,reference:row.reference,due:row.deadline,state:row.state}))}:null;
    const actions:OverviewAction[]=[];
    if (actor.party==='customer') {
      const contact=effectiveBillingContacts(db,actor.org).some(person=>person.id===actor.userId);
      if (contact) {
        const offer=db.prepare("SELECT fee_paise,deadline FROM billing_fee_offers WHERE organization_id=? AND party='admin' AND status='pending' AND deadline>?")
          .get(actor.org,now) as {fee_paise:number;deadline:number}|undefined;
        if (offer) actions.push({label:'Review fee offer',reference:'Company fee agreement',to:'/customer/billing',
          title:'Company fee proposal',status:'Awaiting your response',amountPaise:offer.fee_paise,deadline:offer.deadline});
        const quotes=listQuotations(db,actor,'',0,'issued').rows as {id:string;reference:string;token_quantity:number|null;auction_status:string|null;
          tender_status:string|null;feePaise:number;expires_at:number|null}[];
        for (const quote of quotes.filter(row=>row.auction_status!=='cancelled'&&row.tender_status!=='rejected').slice(0,3))
          actions.push({label:'Review issued quotation',reference:quote.reference,to:'/customer/billing/quotations?quote='+encodeURIComponent(quote.id)+
            (quote.token_quantity?'&kind=token':''),title:quote.token_quantity?'Token purchase quotation':'Service quotation',
            status:'Awaiting acceptance',amountPaise:quote.feePaise,deadline:quote.expires_at});
      }
      const overdue=portfolio.credit.overdue.get(actor.org);
      const rejected=db.prepare(`WITH latest AS (
        SELECT r.obligation_id,r.quote_revision,d.status,
          row_number() OVER (PARTITION BY r.obligation_id,r.quote_revision ORDER BY r.requested_at DESC,r.rowid DESC) AS position
        FROM billing_credit_requests r LEFT JOIN billing_credit_decisions d ON d.request_id=r.id WHERE r.organization_id=?
      ) SELECT obligation_id,quote_revision FROM latest WHERE position=1 AND status='rejected'`).all(actor.org) as
        {obligation_id:string;quote_revision:number}[];
      const rejectedCredit=new Set(rejected.map(row=>JSON.stringify([row.obligation_id,row.quote_revision])));
      for (const row of portfolio.payments) {
        if (!row.outstanding||!canManagePayment(db,row,actor)) continue;
        if (rejectedCredit.has(JSON.stringify([row.id,row.revision])))
          actions.push({label:'Review rejected pay-later request',reference:row.reference,
            to:'/customer/billing/pay-later?status=rejected&q='+encodeURIComponent(row.reference),title:'Pay-later request',
            status:'Rejected',amountPaise:null,deadline:null});
        if (actions.length>=8) break;
        if (row.pending) continue;
        if (overdue?.size&&!overdue.has(row.id)) continue;
        actions.push({label:row.latestDecision==='rejected'?'Review rejected payment':'Review outstanding payment',reference:row.reference,
          to:'/customer/billing/payments?quote='+encodeURIComponent(row.id)+'&revision='+row.revision,
          title:row.quantity?'Outstanding token purchase':'Outstanding service quotation',amountPaise:row.outstanding,
          status:overdue?.has(row.id)?'Overdue':row.latestDecision==='rejected'?'Payment rejected':'Payment outstanding',
          deadline:approvedPaymentDeadline(db,row)});
        if (actions.length>=8) break;
      }
    }
    const metrics=serialize(total);
    const common={company,fee:detail?.fee??null,commercialStatus:detail?.commercialStatus??null,credit,actions};
    if (actor.party==='admin') return {...common,metrics,activity:[]};
    const {verifiedCash,verifiedTds,cashApplied,tdsApplied,excessCash,unallocatedCash,refundedCash,adminFee,holds,reconcile,...customer}=metrics;
    return {...common,metrics:customer,activity:recentCompanyActivity(db,actor.org)};
  })();
}
