import {useCallback,useEffect,useState,type ReactNode} from 'react';
import {Link,Navigate,useLocation,useParams,useSearchParams} from 'react-router-dom';
import {FinancialPagination,IssuedTokenRows,PaymentDetail,PaymentRows,PaymentWorkspace,PendingTokenRows,TokenAllocation,TokenCollection,usePaymentRead,
  type DirectoryRow,type PendingPurchase,type Token} from '../../components/PaymentWorkspace';
import {paymentButton as button,paymentMoney as money} from '../../components/PaymentSubmission';
import {SearchInput} from '../../components/SearchInput';
import {SearchableSelect} from '../../components/SearchableSelect';
import {tenderTimeLabel} from '../../types/tender-schedule';
import {BillingStatus,BillingTable,billingButton} from '../../components/BillingPresentation';

const portal='/admin/billing';
const api='/api'+portal;
const payments=portal+'/payments';
const tokens=portal+'/tokens';
const panel='min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-4';
const stamp=(value:string|number)=>tenderTimeLabel(typeof value==='number'?new Date(value).toISOString():value);
const count=(value:string)=>new Intl.NumberFormat('en-IN').format(BigInt(value));
const companyPath=(root:string,id:string)=>root+'/company/'+encodeURIComponent(id);
const reportPath=(organisation:string,quote:string,revision:number)=>companyPath(payments,organisation)+'/quote/'+encodeURIComponent(quote)+'/'+revision;
const safeSearch=(value:unknown)=>typeof value==='string'&&value.startsWith('?')?value:'';
type Company={id:string;name:string;email:string|null};
type PaymentSummary={company:Company;pending:number;verifiedCash:string;cashApplied:string;tdsApplied:string;excessCash:string;
  outstanding:string;unallocatedCash:string};
type TokenSummary={company:Company;available:string;totalIssued:string;pendingCount:number;pendingQuantity:string};
type Page<T>={rows:T[];more:boolean};
type ReturnState={directorySearch?:string;paymentSearch?:string;queue?:boolean};
type History={id:string|number;obligation_id:string;revision:number;reference:string;recorded_at:string|number;
  action?:string;note:string|null;actor?:string;bank_reference?:string;cash_paise?:number;kind?:string;receipt_number?:string};

function useDirectory() {
  const [params,setParams]=useSearchParams();
  const {state}=useLocation();
  const q=params.get('q')??'';
  const [input,setInput]=useState(q);
  useEffect(()=>setInput(q),[q]);
  const modify=useCallback((key:string,value:string,replace=false)=>{
    setParams(current=>{
      const next=new URLSearchParams(current);
      if (value) next.set(key,value);
      else next.delete(key);
      if (key!=='page') next.delete('page');
      return next;
    },{replace,state});
  },[setParams,state]);
  const onSearch=useCallback((text:string)=>{if(text.trim()!==q)modify('q',text.trim(),true);},[modify,q]);
  const parsed=Number(params.get('page')??0);
  const page=Number.isSafeInteger(parsed)&&parsed>=0&&parsed<=10_000?parsed:0;
  return {params,q,page,modify,onSearch,input,setInput,
    setPage:(value:number)=>modify('page',value?String(value):'')};
}

type Directory=ReturnType<typeof useDirectory>;
function ResultsSearch({directory,label}:{directory:Directory;label:string}) {
  return <SearchInput showLabel label={label} value={directory.input} onChange={directory.setInput} onSearch={directory.onSearch}/>;
}

function ReadState({error,loading,reload,children}:{error:string;loading:boolean;reload:()=>void;children:ReactNode}) {
  return error?<p role="alert">{error} <button type="button" className={button} onClick={reload}>Retry</button></p>:
    loading?<p role="status">Loading financial records…</p>:children;
}

function Breadcrumbs({area,parents=[],current}:{area:'Payments'|'Tokens';parents?:{href:string;label:string}[];current:string}) {
  return <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 text-sm text-slate-700">
    <Link className="text-blue-800 underline" to={portal+'/quotations'}>Billing</Link>
    <span aria-hidden="true">/</span><Link className="text-blue-800 underline" to={area==='Payments'?payments:tokens}>{area}</Link>
    {parents.map(parent=><span key={parent.href} className="flex flex-wrap gap-2">
      <span aria-hidden="true">/</span><Link className="text-blue-800 underline" to={parent.href}>{parent.label}</Link>
    </span>)}
    <span aria-hidden="true">/</span><span aria-current="page">{current}</span>
  </nav>;
}

function CompanyIdentity({company}:{company:Company}) {
  return <><strong className="break-words">{company.name}</strong>
    <p className="break-all text-xs text-slate-600">{company.id}{company.email&&' · '+company.email}</p></>;
}

function CompaniesDirectory({kind}:{kind:'payments'|'tokens'}) {
  const dir=useDirectory();
  const location=useLocation();
  const billing=kind==='payments';
  const root=billing?payments:tokens;
  const result=usePaymentRead<Page<PaymentSummary|TokenSummary>>('/api'+root+'/companies?'+new URLSearchParams({q:dir.q,page:String(dir.page)}));
  const headers=billing?['Company',...['Pending verification','Verified cash','Open obligations','Reconciliation'].map(label=>({label,numeric:true})),'Attention','Action']:
    ['Company',...['Available tokens','Total issued historically','Pending purchases'].map(label=>({label,numeric:true})),'Action'];
  return <section className={panel}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-bold">{billing?'Company payments':'Company tokens'}</h1>
      {billing&&<Link className={button} to={payments+'/pending'} state={{directorySearch:location.search}}>Pending verification queue</Link>}
    </header>
    <ResultsSearch directory={dir} label="Search companies"/>
    <ReadState {...result}>{result.data?.rows.length?<BillingTable label={billing?'Company payment directory':'Company token directory'} columns={headers}>
        {result.data.rows.map(row=><tr key={row.company.id}>
          <td className="min-w-32"><CompanyIdentity company={row.company}/></td>
          {'pending' in row?<>
            <td className="text-right tabular-nums">{row.pending}</td><td className="whitespace-nowrap text-right tabular-nums">{money(row.verifiedCash)}</td><td className="whitespace-nowrap text-right tabular-nums">{money(row.outstanding)}</td>
            <td className="whitespace-nowrap text-right tabular-nums">{money((BigInt(row.unallocatedCash)+BigInt(row.excessCash)).toString())}</td>
            <td><BillingStatus tone={row.pending||row.excessCash!=='0'||row.unallocatedCash!=='0'?'attention':'neutral'}>{row.pending?'Verification pending':row.excessCash!=='0'||row.unallocatedCash!=='0'?'Reconciliation needed':
              row.outstanding!=='0'?'Payment outstanding':'No action due'}</BillingStatus></td>
          </>:<>
            <td className="text-right font-semibold tabular-nums">{count(row.available)}</td><td className="text-right tabular-nums">{count(row.totalIssued)}</td>
            <td className="text-right tabular-nums">{row.pendingCount} {row.pendingCount===1?'purchase':'purchases'} · {count(row.pendingQuantity)} requested</td>
          </>}
          <td><Link className={billingButton+' whitespace-nowrap'} to={companyPath(root,row.company.id)}
            state={{directorySearch:location.search}}>{billing?'View Payments':'View Company Tokens'}</Link></td>
        </tr>)}
    </BillingTable>:<p>No companies match this search.</p>}</ReadState>
    <FinancialPagination page={dir.page} more={Boolean(result.data?.more)} setPage={dir.setPage}/>
  </section>;
}

const sections=[['obligations','Obligations'],['pending','Pending'],['verified','Verified'],['rejected','Rejected'],
  ['reversed','Corrections'],['reconciliation','Reconciliation'],['audit','Audit']] as const;

function WorkspaceTabs({choices,active,select,label}:{choices:readonly (readonly [string,string])[];active:string;select:(id:string)=>void;label:string}) {
  return <nav aria-label={label} className="flex flex-wrap gap-2">
    {choices.map(([id,title])=><button key={id} type="button" className={button+(active===id?' border-blue-500 text-blue-900':'')}
      aria-pressed={active===id} onClick={()=>select(id)}>{title}</button>)}
  </nav>;
}

function CompanyPayments({id}:{id:string}) {
  const dir=useDirectory();
  const location=useLocation();
  const state=location.state as ReturnState|null;
  const requested=dir.params.get('section');
  const section=sections.find(([key])=>key===requested)?.[0]??'obligations';
  const root=api+'/payments/companies/'+encodeURIComponent(id);
  const summary=usePaymentRead<PaymentSummary>(root);
  return <div className="space-y-3">
    <Breadcrumbs area="Payments" parents={[{href:payments+safeSearch(state?.directorySearch),label:'Companies'}]}
      current={summary.data?.company.name??'Company'}/>
    <section className={panel}>
      <h1 className="text-2xl font-bold">Company payment workspace</h1>
      <ReadState {...summary}>{summary.data&&<><CompanyIdentity company={summary.data.company}/>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          <div><dt>Pending verification</dt><dd className="font-semibold">{summary.data.pending}</dd></div>
          <div><dt>Verified bank cash</dt><dd className="font-semibold">{money(summary.data.verifiedCash)}</dd></div>
          <div><dt>Cash allocated</dt><dd className="font-semibold">{money(summary.data.cashApplied)}</dd></div>
          <div><dt>Verified TDS allocated</dt><dd className="font-semibold">{money(summary.data.tdsApplied)}</dd></div>
          <div><dt>Open obligations</dt><dd className="font-semibold">{money(summary.data.outstanding)}</dd></div>
          <div><dt>Cash to reconcile</dt><dd className="font-semibold">{money((BigInt(summary.data.excessCash)+BigInt(summary.data.unallocatedCash)).toString())}</dd></div>
        </dl>
        <Link className={button} to={companyPath(tokens,id)}>Company tokens</Link></>}</ReadState>
    </section>
    {summary.data&&<section className={panel}>
      <WorkspaceTabs choices={sections} active={section} select={value=>dir.modify('section',value==='obligations'?'':value)} label="Company payment sections"/>
      <ResultsSearch directory={dir} label={section==='audit'?'Search payment audit':'Search company payment records'}/>
      {section==='audit'||section==='reconciliation'
        ?<CompanyPaymentHistory root={root} id={id} section={section} directory={dir}/>
        :<PaymentRecordList url={root+'/records'} directory={dir} section={section}/>}
    </section>}
  </div>;
}

function PaymentRecordList({url,directory:dir,section,queue=false}:{url:string;directory:Directory;section:string;queue?:boolean}) {
  const location=useLocation();
  const parent=location.state as ReturnState|null;
  const result=usePaymentRead<Page<DirectoryRow>>(url+'?'+new URLSearchParams({section,q:dir.q,page:String(dir.page),
    ...(queue&&dir.params.get('attention')?{attention:dir.params.get('attention')!}:{})}));
  return <>
    <ReadState {...result}>{result.data?.rows.length?<PaymentRows rows={result.data.rows} showCompanyId action={row=><Link
      className={button} state={{directorySearch:parent?.directorySearch,paymentSearch:location.search,queue}}
      to={reportPath(row.organization_id,row.id,row.revision)+(section!=='obligations'&&row.claim_id?'?claim='+encodeURIComponent(row.claim_id):'')}>
      {row.claim_status==='pending'?'Review submission':'View payment record'}
    </Link>}/>:<p>{queue?'No pending submissions match this view.':'No company payment records match this view.'}</p>}</ReadState>
    <FinancialPagination page={dir.page} more={Boolean(result.data?.more)} setPage={dir.setPage}/>
  </>;
}

function CompanyPaymentHistory({root,id,section,directory:dir}:{root:string;id:string;section:'audit'|'reconciliation';directory:Directory}) {
  const location=useLocation();
  const result=usePaymentRead<Page<History>>(root+'/records?'+new URLSearchParams({section,q:dir.q,page:String(dir.page)}));
  return <>
    <ReadState {...result}>{result.data?.rows.length?<div className="divide-y rounded-lg border">
      {result.data.rows.map(row=><article key={row.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
        <div className="min-w-0 break-words"><strong>{row.reference} · {row.kind??row.action?.replace(/_/g,' ')}</strong>
          <p>{stamp(row.recorded_at)}{row.actor?' · '+row.actor:''}</p>
          {row.cash_paise!=null&&<p>{money(row.cash_paise)} in cash · {row.bank_reference}</p>}{row.note&&<p>{row.note}</p>}
        </div>
        <Link className={button} to={reportPath(id,row.obligation_id,row.revision)}
          state={{directorySearch:(location.state as ReturnState|null)?.directorySearch,paymentSearch:location.search}}>View payment record</Link>
      </article>)}
    </div>:<p>No {section==='audit'?'payment audit entries':'cash reconciliation records'} match this view.</p>}</ReadState>
    <FinancialPagination page={dir.page} more={Boolean(result.data?.more)} setPage={dir.setPage}/>
  </>;
}

function PendingQueue() {
  const dir=useDirectory();
  const previous=useLocation().state as ReturnState|null;
  return <div className="space-y-3">
    <Breadcrumbs area="Payments" parents={[{href:payments+safeSearch(previous?.directorySearch),label:'Companies'}]} current="Pending verification"/>
    <section className={panel}>
      <h1 className="text-2xl font-bold">Pending verification queue</h1>
      <div className="grid items-start gap-3 sm:grid-cols-2">
        <ResultsSearch directory={dir} label="Search pending submissions"/>
        <SearchableSelect label="Payment attention" placeholder="All pending submissions" value={dir.params.get('attention')??''}
          onChange={value=>dir.modify('attention',value)} options={[{id:'reported',primary:'Reported for review'}]}/>
      </div>
      <PaymentRecordList url={api+'/payments/queue'} directory={dir} section="pending" queue/>
    </section>
  </div>;
}

export function AdminPayments({queue=false}:{queue?:boolean}) {
  const {companyId,quoteId,revision}=useParams();
  const [params]=useSearchParams();
  const location=useLocation();
  const state=location.state as ReturnState|null;
  if (companyId&&quoteId&&revision) {
    const claim=params.get('claim')??undefined;
    const company=companyPath(payments,companyId);
    const back=state?.queue?payments+'/pending'+safeSearch(state.paymentSearch):company+safeSearch(state?.paymentSearch);
    return <div className="space-y-3">
      <Breadcrumbs area="Payments" parents={[
        ...(state?.queue?[{href:back,label:'Pending verification'}]:[]),
        {href:company+(!state?.queue?safeSearch(state?.paymentSearch):''),label:'Company payment workspace'},
      ]} current="Payment details"/>
      {claim&&<Link className={button} to={reportPath(companyId,quoteId,Number(revision))} state={state}>View full quotation payment history</Link>}
      <PaymentDetail key={companyId+':'+quoteId+':'+revision+':'+(claim??'')} endpoint={api+'/payments'} admin
        path={api+'/payments/'+encodeURIComponent(quoteId)+'/'+encodeURIComponent(revision)} company={companyId} claim={claim}/>
    </div>;
  }
  if (queue) return <PendingQueue/>;
  if (companyId) return <CompanyPayments key={companyId} id={companyId}/>;
  if (params.has('quote')&&params.has('revision')) return <PaymentWorkspace admin/>;
  return <CompaniesDirectory kind="payments"/>;
}

function CompanyTokens({id}:{id:string}) {
  const dir=useDirectory();
  const previous=useLocation().state as ReturnState|null;
  const isPending=dir.params.get('section')==='pending';
  const root=api+'/tokens/companies/'+encodeURIComponent(id);
  const summary=usePaymentRead<TokenSummary>(root);
  return <div className="space-y-3">
    <Breadcrumbs area="Tokens" parents={[{href:tokens+safeSearch(previous?.directorySearch),label:'Companies'}]}
      current={summary.data?.company.name??'Company'}/>
    <section className={panel}>
      <h1 className="text-2xl font-bold">Company token workspace</h1>
      <ReadState {...summary}>{summary.data&&<><CompanyIdentity company={summary.data.company}/>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div><dt>Available tokens</dt><dd className="font-semibold">{count(summary.data.available)}</dd></div>
          <div><dt>Total issued historically</dt><dd className="font-semibold">{count(summary.data.totalIssued)}</dd></div>
          <div><dt>Pending purchases</dt><dd className="font-semibold">{summary.data.pendingCount} · {count(summary.data.pendingQuantity)} requested</dd></div>
        </dl>
        <Link className={button} to={companyPath(payments,id)}>Company payments</Link></>}</ReadState>
    </section>
    {summary.data&&<section className={panel}>
      <WorkspaceTabs choices={[[ 'issued','Issued history'],['pending','Pending purchases']]} active={isPending?'pending':'issued'}
        select={value=>dir.modify('section',value==='issued'?'':value)} label="Company token sections"/>
      <ResultsSearch directory={dir} label="Search company token history"/>
      <CompanyTokenHistory id={id} url={isPending?root+'/pending':api+'/tokens'} directory={dir} pending={isPending}/>
    </section>}
  </div>;
}

function CompanyTokenHistory({id,url,directory:dir,pending}:{id:string;url:string;directory:Directory;pending:boolean}) {
  const result=usePaymentRead<Page<Token|PendingPurchase>>(url+'?'+new URLSearchParams({company:id,q:dir.q,page:String(dir.page)}));
  return <>
    <ReadState {...result}>{result.data?.rows.length
      ?pending?<PendingTokenRows rows={result.data.rows as PendingPurchase[]} admin company={id}/>:<IssuedTokenRows rows={result.data.rows as Token[]} admin/>
      :<p>No {pending?'pending purchases':'issued token purchases'} match this view.</p>}</ReadState>
    <FinancialPagination page={dir.page} more={Boolean(result.data?.more)} setPage={dir.setPage}/>
  </>;
}

export function AdminTokens() {
  const {companyId}=useParams();
  const [params]=useSearchParams();
  const legacy=params.get('company');
  const token=params.get('token'),ordinal=params.get('ordinal');
  if (token&&ordinal) return <TokenAllocation token={token} ordinal={ordinal} admin/>;
  const purchase=params.get('purchase');
  if (purchase&&companyId) return <TokenCollection token={purchase} admin company={companyId}/>;
  if (companyId) return <CompanyTokens key={companyId} id={companyId}/>;
  if (legacy) return <Navigate replace to={companyPath(tokens,legacy)}/>;
  return <CompaniesDirectory kind="tokens"/>;
}
