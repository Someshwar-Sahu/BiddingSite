import {useEffect,useId,useState} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {FinancialPagination,usePaymentRead} from './PaymentWorkspace';
import {paymentMoney as money} from './PaymentSubmission';
import {SearchInput,searchField,searchLabel} from './SearchInput';
import {tenderTimeLabel} from '../types/tender-schedule';
import {BillingFacts,BillingHeading,BillingQueue,BillingSection,BillingStatus,BillingTable,PrimaryMetrics,billingButton,billingFocus,billingPrimary} from './BillingPresentation';

const adminRoot='/admin/billing',buyerRoot='/customer/billing';
const card='min-w-0 space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5';
const link='font-semibold text-blue-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-blue-700';
const field='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const stamp=(value:number)=>tenderTimeLabel(new Date(value).toISOString());
const fmt=new Intl.NumberFormat('en-IN');
const count=(value:number|string|bigint)=>fmt.format(BigInt(value));
const encode=encodeURIComponent;
const commercial:Record<string,string>={initial:'Agreement required',active:'Agreed',suspended:'Suspended'};
type Metrics={outstanding:string;verifiedCash?:string;verifiedTds?:string;refundedCash:string;excessCash?:string;unallocatedCash?:string;
  purchased:string;passes:string;reserved:string;consumed:string;refundLocked:string;refundedTokens:string;
  pendingPayments:number;pendingCredit:number;pendingRefunds:number;approvedRefunds:number;processingRefunds:number;
  overdue:number;holds?:number;adminFee?:number;reconcile?:number};
type Credit={enabled:boolean;used:number;available:number;grace:boolean;
  deadlines:{id:string;revision:number;reference:string;due:number;state:string}[]};
type Overview={company:{id:string;name:string;email:string}|null;fee:number|null;commercialStatus:string|null;
  metrics:Metrics;credit:Credit|null;actions:{label:string;reference:string;to:string;title:string;status:string;amountPaise:number|null;deadline:number|null}[];
  activity:{kind:string;reference:string;id:string;revision:number|null;at:number;amountPaise:number|null}[]};
type Company=Metrics&{id:string;name:string;email:string;fee:number|null;commercialStatus:string;capacity:number;
  days:number|null;creditUsed:number;creditAvailable:number};

function ReadState({error,reload}:{error?:string;reload:()=>void}) {
  return error?<div className={card} role="alert">{error} <button type="button" className={link} onClick={reload}>Retry</button></div>:
    <p role="status" className={card}>Loading billing records…</p>;
}

function CreditLine({credit,status,overdue}:{credit:Credit;status:string|null;overdue:number}) {
  return <div className="space-y-2 text-sm">
    <BillingStatus tone={!credit.enabled?'neutral':overdue||credit.grace||!credit.available||status==='suspended'?'attention':'success'}>
      {!credit.enabled?'Not enabled':overdue||credit.grace||status==='suspended'?'Restricted':credit.available?'Enabled':'Capacity used'}
    </BillingStatus>
    <p className="font-medium tabular-nums">{credit.enabled?count(credit.available)+' available · '+count(credit.used)+' in use':
      credit.used?count(credit.used)+' existing commitments · New pay-later disabled':'Pay-later is disabled for this company.'}</p>
    {overdue>0?<p className="text-amber-800">Settle overdue obligations before making a new cash commitment.</p>:
      credit.grace?<p className="text-amber-800">New approvals are paused while an overdue transfer is being verified.</p>:
      status==='suspended'?<p className="text-amber-800">New pay-later commitments are suspended.</p>:
      credit.enabled&&!credit.available?<p className="text-slate-600">Your authorized commitments use all available slots.</p>:null}
  </div>;
}

function AccountingExport({company}:{company?:string}) {
  const [open,setOpen]=useState(false);
  const id=useId();
  return <div className="relative" onKeyDown={event=>{if(event.key==='Escape'&&open){setOpen(false);event.currentTarget.querySelector('button')?.focus();}}}>
    <button type="button" className={billingButton} aria-expanded={open} aria-controls={open?id:undefined} onClick={()=>setOpen(!open)}>Accounting export</button>
    {open&&<form id={id} aria-label="Accounting export filters" className="z-10 mt-2 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:absolute sm:right-0 sm:w-72" action="/api/admin/billing/accounting.csv" method="get">
      {company&&<input type="hidden" name="company" value={company}/>}
      <label className="grid gap-1 text-sm">Entry type<select name="kind" className={field}>
        <option value="">All entries</option><option value="cash_received">Verified cash</option><option value="tds_verified">Verified TDS</option>
        <option value="refund_paid">Completed refunds</option><option value="excess_returned">Excess returned</option>
        <option value="reversal">Reversals</option><option value="unallocated_credit">Unallocated credits</option>
      </select></label>
      <label className="grid gap-1 text-sm">From date (IST)<input className={field} name="from" type="date"/></label>
      <label className="grid gap-1 text-sm">To date (IST)<input className={field} name="to" type="date"/></label>
      <div className="flex flex-wrap gap-2"><button type="submit" formAction="/api/admin/billing/accounting.xlsx" className={billingPrimary}>Download Excel</button>
        <button type="submit" className={billingButton}>Download CSV</button></div>
    </form>}
  </div>;
}

function activityLink(item:Overview['activity'][number]) {
  if (item.kind.startsWith('Payment')&&item.revision!==null)
    return buyerRoot+'/payments?quote='+encode(item.id)+'&revision='+item.revision;
  if (item.kind.startsWith('Refund')) return buyerRoot+'/refunds?refund='+encode(item.id);
  if (item.kind.startsWith('Pay-later')) return buyerRoot+'/pay-later?q='+encode(item.reference);
  if (item.kind.startsWith('Token')||item.kind==='Auction Pass issued') return buyerRoot+'/tokens';
  if (item.kind.startsWith('Quotation')) return buyerRoot+'/quotations?quote='+encode(item.id);
  return buyerRoot;
}

function CustomerActions({actions}:{actions:Overview['actions']}) {
  if (!actions.length) return <p className="text-sm text-slate-600">No billing actions are assigned to you.</p>;
  return <ul className="divide-y divide-slate-100">{actions.map(item=><li key={item.to} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
    <div className="min-w-0 space-y-1">
      <p className="font-semibold text-slate-950">{item.title}</p>
      <p className="break-words text-xs text-slate-600">{item.reference}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {item.amountPaise!==null&&<strong className="tabular-nums">{money(item.amountPaise)}</strong>}
        <BillingStatus tone={item.status==='Overdue'||item.status.includes('rejected')?'attention':'neutral'}>{item.status}</BillingStatus>
      </div>
      {item.deadline!==null&&<p className="text-xs text-slate-600">Deadline · {stamp(item.deadline)}</p>}
    </div>
    <Link to={item.to} className={item.amountPaise!==null?billingPrimary:billingButton}>{item.label}</Link>
  </li>)}</ul>;
}

function BillingActivity({items}:{items:Overview['activity']}) {
  if (!items.length) return <p className="text-sm text-slate-600">No billing activity has been recorded for this company.</p>;
  return <ol className="divide-y divide-slate-100">{items.map((item,index)=>{
    const completed=/accepted|verified|approved|completed|updated|issued|consumed|restored/.test(item.kind);
    const attention=/rejected|reversed|withdrawn/.test(item.kind);
    return <li key={item.kind+item.id+index}>
      <Link to={activityLink(item)} className={'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-sm px-1 py-2.5 hover:bg-blue-50 '+billingFocus}>
        <div className="min-w-0">
          <p className="flex items-baseline gap-2 text-sm font-semibold text-slate-900"><span aria-hidden="true" className={'mt-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full '+(attention?'bg-amber-600':completed?'bg-emerald-600':'bg-slate-400')}/>{item.kind}</p>
          <p className="mt-0.5 break-words pl-3.5 text-xs text-slate-600">{item.reference}<br/>
            <time dateTime={new Date(item.at).toISOString()}>{stamp(item.at)}</time></p>
        </div>
        <span className="flex items-center gap-2 text-xs font-semibold tabular-nums text-slate-700">
          {item.amountPaise!==null&&money(item.amountPaise)}<span aria-hidden="true" className="text-base text-blue-700">›</span>
        </span>
      </Link>
    </li>;
  })}</ol>;
}

export function BillingOverview({admin=false}:{admin?:boolean}) {
  const {companyId}=useParams();
  const root=admin?adminRoot:buyerRoot;
  const response=usePaymentRead<Overview>('/api'+root+'/overview'+(admin&&companyId?'?company='+encode(companyId):''));
  if (!response.data) return <ReadState {...response}/>;
  const {company,metrics,fee,commercialStatus,credit,actions,activity}=response.data;
  const org=companyId?encode(companyId):'';
  const companyPage=(section:string)=>root+'/'+section+(org?'/company/'+org:'');
  const adminActions:{label:string;count:number;to:string}[]=[
    {label:'Payments awaiting verification',count:metrics.pendingPayments,to:org?companyPage('payments')+'?section=pending':root+'/payments/pending'},
    {label:'Pay-later requests awaiting review',count:metrics.pendingCredit,to:org?companyPage('pay-later')+'?status=pending':root+'/pay-later/pending'},
    {label:'Refund requests awaiting review',count:metrics.pendingRefunds,to:org?companyPage('refunds')+'?status=requested':root+'/refunds/pending?status=requested'},
    {label:'Approved refunds awaiting transfer',count:metrics.approvedRefunds,to:org?companyPage('refunds')+'?status=approved':root+'/refunds/pending?status=approved'},
    {label:'Refund transfers in progress',count:metrics.processingRefunds,to:org?companyPage('refunds')+'?status=processing':root+'/refunds/pending?status=processing'},
    {label:'Overdue obligations',count:metrics.overdue,to:org?companyPage('pay-later'):root+'/pay-later?state=overdue'},
    {label:'Auctions on billing hold',count:metrics.holds??0,to:'/admin/auctions?tab=scheduled&financial=held'+(org?'&company='+org:'')},
    {label:'Cash items for reconciliation',count:metrics.reconcile??0,to:org?companyPage('payments')+'?section=reconciliation':root+'/companies?attention=reconciliation'},
    {label:'Fee offers awaiting Admin response',count:metrics.adminFee??0,to:root+'/fees?'+(org?'company='+org:'status=admin_response')},
  ].filter(item=>item.count>0);
  const entitlementRows=[
    ...(admin?[{label:'Available purchased tokens',value:count(metrics.purchased)},{label:'Available Auction Passes',value:count(metrics.passes)}]:[]),
    {label:'Reserved entitlements',value:count(metrics.reserved)},
    ...(admin?[{label:'Consumed',value:count(metrics.consumed)},{label:'Refund-locked',value:count(metrics.refundLocked)},
      {label:'Refunded entitlements',value:count(metrics.refundedTokens)}]:[]),
  ];
  const entitlements=<BillingSection title="Auction entitlements" action={<Link className={billingButton} to={companyPage('tokens')}>View entitlements</Link>}>
    <BillingFacts items={entitlementRows}/>
  </BillingSection>;
  const agreedFee=company&&<BillingSection title="Agreed auction fee">
    <BillingFacts items={[{label:'Fee per auction',value:fee===null?'Agreement required':money(fee)}]}/>
  </BillingSection>;
  const creditSection=credit&&<BillingSection title="Pay-later" action={<Link to={companyPage('pay-later')} className={billingButton}>View pay-later</Link>}>
    <CreditLine credit={credit} status={commercialStatus} overdue={metrics.overdue}/>
    {!admin&&(!credit.enabled||metrics.overdue>0)&&<Link to={companyPage('payments')} className={billingButton+' mt-3'}>View payment options</Link>}
    {!admin&&credit.enabled&&credit.available>0&&!credit.grace&&!metrics.overdue&&commercialStatus==='active'&&
      <Link className={billingButton+' mt-3'} to={companyPage('pay-later')+'?view=eligible'}>View quotations eligible for pay-later</Link>}
    {credit.deadlines.length>0&&<ul className="mt-2 divide-y divide-slate-100 text-sm">{credit.deadlines.map(row=>
      <li key={row.id} className="flex flex-wrap justify-between gap-x-2 py-2"><Link className={link} to={admin?companyPage('payments')+'/quote/'+encode(row.id)+'/'+row.revision:
        root+'/payments?quote='+encode(row.id)+'&revision='+row.revision}>{row.reference}</Link>
        <span className="text-slate-700">{stamp(row.due)}{row.state==='overdue'?' · Overdue':row.state==='grace'?' · Verification grace':''}</span></li>)}</ul>}
  </BillingSection>;
  return <div className="min-w-0 space-y-4" data-billing-overview={admin?'admin':'customer'}>
    {companyId&&<nav aria-label="Company billing breadcrumbs" className="flex flex-wrap gap-3 text-sm">
      <Link className={link} to={root}>Billing overview</Link><Link className={link} to={root+'/companies'}>Companies</Link>
      <span aria-current="page">{company?.name}</span>
    </nav>}
    <BillingHeading title={admin&&company?company.name:'Billing overview'} description={admin?(company?
      `${company.id} · ${company.email}`:'Monitor financial obligations and review work across companies.'):
      `Review ${company?.name??'your company'} billing, commitments and auction entitlements.`}
      actions={admin&&<>{!company&&<Link className={billingPrimary} to={root+'/companies'}>Company financial directory</Link>}
        <AccountingExport company={company?.id}/></>}/>
    <PrimaryMetrics items={admin?[
      {label:'Verified cash received',value:money(metrics.verifiedCash??'0'),highlight:true},
      {label:'Outstanding accepted obligations',value:money(metrics.outstanding)},
      {label:'Overdue obligations',value:count(metrics.overdue),attention:metrics.overdue>0},
      {label:'Recorded outgoing refunds',value:money(metrics.refundedCash)},
    ]:[
      {label:'Outstanding accepted obligations',value:money(metrics.outstanding),highlight:true},
      {label:'Overdue obligations',value:count(metrics.overdue),attention:metrics.overdue>0},
      {label:'Available purchased tokens',value:count(metrics.purchased)},
      {label:'Available Auction Passes',value:count(metrics.passes)},
    ]}/>
    {admin&&company&&<BillingSection title="Company records">
      <nav aria-label="Company financial records" className="flex flex-wrap gap-2">
        <Link className={billingButton} to={root+'/fees?company='+org}>Fee agreement</Link>
        <Link className={billingButton} to={root+'/quotations?company='+org}>Quotations</Link>
        {['Payments','Pay-later','Tokens','Refunds'].map(section=><Link key={section} className={billingButton} to={companyPage(section.toLowerCase())}>{section}</Link>)}
        <Link className={billingButton} to={'/admin/settings/companies?company='+org}>Company billing policy</Link>
      </nav>
    </BillingSection>}
    <BillingSection title="Action required">
      {admin?<BillingQueue items={adminActions} empty="No billing queues currently require action."/>:<CustomerActions actions={actions}/>}
    </BillingSection>
    {admin?<div className="grid items-start gap-4 lg:grid-cols-2">
      <BillingSection title="Cash reconciliation">
        <BillingFacts items={[
          {label:'Verified TDS',value:money(metrics.verifiedTds??'0')},
          {label:'Verified excess cash',value:money(metrics.excessCash??'0')},
          {label:'Unallocated cash',value:money(metrics.unallocatedCash??'0')},
        ]}/>
        <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-600">Excess cash exceeds an obligation. Unallocated cash has no applied balance.</p>
      </BillingSection>
      {entitlements}
      {!company&&creditSection}
      {agreedFee}
    </div>:<>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {creditSection}
        <BillingSection title="Awaiting review" action={<Link to={root+'/payments'} className={billingButton}>View payments</Link>}>
          <BillingQueue empty="No records are awaiting review." items={[
            {label:'Awaiting payment verification',count:metrics.pendingPayments,to:root+'/payments?status=pending'},
            {label:'Pay-later requests pending',count:metrics.pendingCredit,to:root+'/pay-later?status=pending'},
            {label:'Open refunds',count:metrics.pendingRefunds+metrics.processingRefunds+metrics.approvedRefunds,to:root+'/refunds?status=open'},
          ].filter(item=>item.count>0)}/>
        </BillingSection>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">{entitlements}{agreedFee}</div>
      <BillingSection title="Recent billing activity"><BillingActivity items={activity}/></BillingSection>
    </>}
    {admin&&company&&creditSection}
  </div>;
}

export function BillingCompanyDirectory() {
  const [params,setParams]=useSearchParams();
  const query=params.get('q')??'',status=params.get('status')??'',attention=params.get('attention')??'';
  const parsed=Number(params.get('page')??0);
  const page=Number.isSafeInteger(parsed)&&parsed>=0&&parsed<=10000?parsed:0;
  const [search,setSearch]=useState(query);
  useEffect(()=>setSearch(query),[query]);
  const result=usePaymentRead<{rows:Company[];more:boolean}>('/api'+adminRoot+'/companies?'+new URLSearchParams({q:query,status,attention,page:String(page)}));
  function update(key:string,value:string) {
    if ((params.get(key)??'')===value) return;
    const next=new URLSearchParams(params);
    if (key!=='page') next.delete('page');
    if (value) next.set(key,value);else next.delete(key);
    setParams(next);
  }
  return <section className={card}>
    <BillingHeading title="Company financial directory" description="Find a company and review its balance, credit and billing actions."
      actions={<Link className={billingButton} to={adminRoot}>Billing overview</Link>}/>
    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <SearchInput showLabel label="Search companies" placeholder="Name, email or company ID" value={search} onChange={setSearch} onSearch={value=>update('q',value)}/>
      <label className="min-w-0"><span className={searchLabel}>Commercial status</span><select className={searchField+' block px-3'} value={status} onChange={event=>update('status',event.target.value)}>
        <option value="">All companies</option>{Object.entries(commercial).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="min-w-0"><span className={searchLabel}>Attention</span><select className={searchField+' block px-3'} value={attention} onChange={event=>update('attention',event.target.value)}>
        <option value="">Any</option><option value="reconciliation">Cash reconciliation</option>
      </select></label>
    </div>
    {!result.data?<ReadState {...result}/>:result.data.rows.length?<BillingTable label="Company balances" columns={[
      'Company','Commercial',{label:'Outstanding',numeric:true},'Pay-later',{label:'Available entitlements',numeric:true},'Next action']}>
        {result.data.rows.map(row=>{
          const company=encode(row.id);
          const next=attention==='reconciliation'?{label:'Reconcile cash',to:adminRoot+'/payments/company/'+company+'?section=reconciliation'}:
            row.pendingPayments?{label:'Verify payment',to:adminRoot+'/payments/company/'+company+'?section=pending'}:
            row.pendingRefunds?{label:'Review refund',to:adminRoot+'/refunds/company/'+company+'?status=requested'}:
            row.pendingCredit?{label:'Review pay-later',to:adminRoot+'/pay-later/company/'+company+'?status=pending'}:null;
          return <tr key={row.id}>
            <td className="min-w-36"><Link className={'break-words rounded-sm font-semibold text-blue-800 hover:text-blue-600 '+billingFocus} to={adminRoot+'/companies/'+company}>{row.name}</Link><p className="break-all text-xs text-slate-600">{row.id}</p><p className="break-all text-xs text-slate-600">{row.email}</p></td>
            <td><BillingStatus tone={row.commercialStatus==='active'?'success':row.commercialStatus==='suspended'?'restricted':'attention'}>{commercial[row.commercialStatus]}</BillingStatus>{row.fee!==null&&<p className="mt-1 whitespace-nowrap text-xs">{money(row.fee)} per auction</p>}</td>
            <td className="whitespace-nowrap text-right tabular-nums">{money(row.outstanding)}{row.overdue>0&&<p className="text-xs font-semibold text-red-800">{count(row.overdue)} overdue</p>}</td>
            <td><BillingStatus tone={row.capacity>0&&row.days&&row.creditAvailable?'success':'neutral'}>{row.capacity>0&&row.days?count(row.creditAvailable)+' available':'Disabled'}</BillingStatus></td>
            <td className="text-right tabular-nums">{count(BigInt(row.purchased)+BigInt(row.passes))}</td>
            <td>{next?<Link className={billingButton} to={next.to}>{next.label}</Link>:<span className="text-slate-600">None pending</span>}
              {row.pendingPayments>0&&<p>{count(row.pendingPayments)} payment submissions</p>}
              {row.pendingRefunds>0&&<p>{count(row.pendingRefunds)} refund requests</p>}</td>
          </tr>;
        })}
    </BillingTable>:<p>No companies match the current filters.</p>}
    <FinancialPagination page={page} more={Boolean(result.data?.more)} setPage={value=>update('page',String(value))}/>
  </section>;
}
