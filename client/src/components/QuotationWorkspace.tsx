import {useCallback,useEffect,useRef,useState} from 'react';
import {Link,NavLink,useLocation,useSearchParams} from 'react-router-dom';
import {SearchInput} from './SearchInput';
import {SearchableSelect} from './SearchableSelect';
import {ContextHelp} from './ContextHelp';
import {ConfirmModal} from './ConfirmModal';
import {tenderTimeLabel} from '../types/tender-schedule';
import {ArrangementPanel} from './PayLaterWorkspace';

type Row={id:string;organization_id:string;reference:string|null;company_name:string;auction_id:string|null;request_number:string|null;
  auction_title:string|null;tender_title:string|null;status:string;feePaise?:number;token_quantity:number|null;issued_at?:number;expires_at?:number};
type Version={revision:number;status:string;fee_paise:number;totalPaise:number;issued_at:number|null;expires_at:number|null;
  accepted_at:string|null;termsVersion:string;terms:string[]};
type Detail={row:Row;versions:Version[];currentFeePaise?:number;mayAccept:boolean;validityDays:number;blocked:string|null;
  creditPreview:{due_at:number|null;capacity:number}|null};
const labels:Record<string,string>={not_prepared:'Awaiting draft',draft:'Draft',issued:'Awaiting acceptance',accepted:'Accepted',
  expired:'Expired',superseded:'Superseded',cancelled:'Cancelled'};
const panel='rounded-xl border border-slate-200 bg-white p-4 space-y-3';
const button='inline-block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50';
const primary='inline-block rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field='rounded-lg border border-slate-300 p-2 text-sm';
const grouping=new Intl.NumberFormat('en-IN');
const money=(paise?:number)=>{
  if (paise==null) return '—';
  const value=BigInt(paise);
  return '₹'+grouping.format(value/100n)+'.'+String(value%100n).padStart(2,'0');
};
const date=(instant:number|string)=>tenderTimeLabel(typeof instant==='number'?new Date(instant).toISOString():instant);
const title=(row:Row)=>row.token_quantity?'Advance token purchase':row.auction_title??row.tender_title??'Procurement record';
const reference=(row:Row)=>row.auction_id??row.request_number;
async function load<T>(url:string,options?:RequestInit):Promise<T> {
  const response=await fetch(url,options);
  const data=await response.json();
  if (!response.ok) throw new Error(data.error??'Unable to load the quotation.');
  return data;
}

export function BillingNavigation({admin=false,quotations=true}:{admin?:boolean;quotations?:boolean}) {
  const {pathname,search}=useLocation();
  const root=admin?'/admin/billing':'/customer/billing';
  const tokens=new URLSearchParams(search).get('kind')==='token';
  const item=(active:boolean)=>'rounded-md px-3 py-2 text-sm font-semibold focus-visible:outline-blue-700 '+
    (active?'bg-blue-100 text-blue-950':'text-slate-700 hover:bg-slate-100');
  return <nav aria-label="Billing sections" className="mb-4 flex flex-wrap items-center gap-1 rounded-lg border bg-white p-1">
    <NavLink end className={({isActive})=>item(isActive)} to={root+(admin?'/fees':'')}>Fee agreement{admin?'s':''}</NavLink>
    {quotations&&<><Link aria-current={pathname===root+'/quotations'&&!tokens?'page':undefined}
      className={item(pathname===root+'/quotations'&&!tokens)} to={root+'/quotations'}>Service quotations</Link>
      <Link aria-current={pathname===root+'/quotations'&&tokens?'page':undefined}
        className={item(pathname===root+'/quotations'&&tokens)} to={root+'/quotations?kind=token'}>Token purchase quotations</Link>
      <NavLink className={({isActive})=>item(isActive)} to={root+'/payments'}>Payments</NavLink>
      <NavLink className={({isActive})=>item(isActive)} to={root+'/pay-later'}>Pay-later</NavLink>
      <NavLink className={({isActive})=>item(isActive)} to={root+'/refunds'}>Refunds</NavLink>
      <NavLink className={({isActive})=>item(isActive)} to={root+'/tokens'}>Tokens</NavLink></>}
    {admin&&<NavLink className={({isActive})=>item(isActive)} to={root+'/settings'}>Billing settings</NavLink>}
  </nav>;
}

function nextAction(status:string,admin:boolean,mayAccept=true) {
  switch(status) {
    case 'not_prepared': return admin?'Check billing setup':'Waiting for NexTrade';
    case 'draft': return admin?'Review and issue':'Waiting for issuance';
    case 'issued': return admin?'Waiting for customer':mayAccept?'Review and accept':'Waiting for a billing contact';
    case 'accepted': return 'Acceptance recorded';
    case 'expired': return admin?'Review for reissue':'Contact NexTrade for a new quotation';
    default: return 'Historical record';
  }
}

export function ProcurementQuotation({kind,source,admin=false,refresh}:{kind:'tender'|'auction';source:string;admin?:boolean;refresh?:unknown}) {
  type Summary=Pick<Detail,'blocked'|'mayAccept'|'currentFeePaise'>&{id:string;reference:string|null;version?:Version;acceptedRevision?:number};
  const root=(admin?'/admin':'/customer')+'/billing/quotations';
  const [summary,setSummary]=useState<Summary|null>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setSummary(undefined);setError(false);
    load<Summary|null>('/api'+root+'/procurement/'+kind+'/'+encodeURIComponent(source),{signal:controller.signal})
      .then(value=>{if(!controller.signal.aborted)setSummary(value);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[root,kind,source,refresh]);
  if (error) return <p role="status" className="text-sm text-slate-600">Quotation details could not be loaded.</p>;
  if (summary===undefined) return <p role="status" className="text-sm text-slate-600">Loading quotation…</p>;
  if (!summary) return null;
  const version=summary.version;
  return <div className="space-y-2"><section aria-label="Associated service quotation" className="flex flex-wrap items-center gap-3 rounded-lg border bg-white px-3 py-2 text-sm">
    <div className="mr-auto"><strong>Service quotation{summary.reference?' · '+summary.reference:''}</strong>
      <p className="text-slate-600">{labels[version?.status??'not_prepared']} · {money(version?.totalPaise??summary.currentFeePaise)} · {nextAction(version?.status??'not_prepared',admin,summary.mayAccept)}</p>
      {summary.blocked&&<p className="text-slate-600">{summary.blocked}</p>}</div>
    <Link className={button} to={root+'?quote='+encodeURIComponent(summary.id)}>View quotation</Link>
    {version&&<a className={button} href={'/api'+root+'/'+encodeURIComponent(summary.id)+'/'+version.revision+'/pdf'}>Download quotation PDF</a>}
  </section>{summary.acceptedRevision&&<ArrangementPanel key={summary.id+':'+summary.acceptedRevision}
    id={summary.id} revision={summary.acceptedRevision} admin={admin} compact/>}</div>;
}

export function QuotationWorkspace({admin=false}:{admin?:boolean}) {
  const root=admin?'/admin/billing':'/customer/billing';
  const endpoint='/api'+root+'/quotations';
  const [params,setParams]=useSearchParams();
  const id=params.get('quote');
  const kind=params.get('kind')==='token'?'token':'service';
  const filter:Record<string,string>=kind==='token'?{kind:'token'}:{};
  const select=async(value:string)=>{
    if (admin && (value.startsWith('tender:')||value.startsWith('auction:'))) {
      const result=await load<{id:string}>(endpoint+'/source',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source:value})});
      setParams({...filter,quote:result.id});
    } else setParams({...filter,quote:value});
  };
  return <div className="space-y-3 text-slate-900">
    {id?<><button type="button" className={button} onClick={()=>setParams({...filter})}>Back to quotations</button>
      <QuotationDetail key={id} endpoint={endpoint+'/'+encodeURIComponent(id)} admin={admin}/></>:
      <QuotationDirectory key={kind} endpoint={endpoint} onSelect={select} admin={admin} kind={kind}/>}
  </div>;
}

function QuotationDirectory({endpoint,onSelect,admin,kind}:{endpoint:string;onSelect:(id:string)=>Promise<void>;admin:boolean;kind:'service'|'token'}) {
  const [search,setSearch]=useState('');
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('');
  const [page,setPage]=useState(0);
  const [retry,setRetry]=useState(0);
  const [error,setError]=useState('');
  const [selectionError,setSelectionError]=useState('');
  const [selecting,setSelecting]=useState(false);
  const [list,setList]=useState<{rows:Row[];more:boolean}>();
  const onSearch=useCallback((value:string)=>{setQuery(value);setPage(0);},[]);
  useEffect(()=>{
    const request=new AbortController();
    setList(undefined);setError('');
    load<{rows:Row[];more:boolean}>(endpoint+'?'+new URLSearchParams({q:query,status,kind,page:String(page)}),{signal:request.signal})
      .then(data=>{if(!request.signal.aborted)setList(data);})
      .catch(failure=>{if(!request.signal.aborted)setError(failure.message);});
    return ()=>request.abort();
  },[endpoint,query,status,kind,page,retry]);
  const select=async(id:string)=>{
    setSelecting(true);setSelectionError('');
    try {await onSelect(id);} catch(error) {setSelectionError(error instanceof Error?error.message:'Unable to open the quotation.');}
    finally {setSelecting(false);}
  };
  const heading=kind==='token'?'Token purchase quotations':'Service quotations';
  return <section className={panel}>
    {admin&&kind==='token'
      ?<TokenQuotationForm title={heading} endpoint={endpoint} onCreated={onSelect}/>
      :<header><h1 className="text-2xl font-bold">{heading}</h1></header>}
    <div className="grid items-start gap-3 sm:grid-cols-[2fr_1fr]">
      <SearchInput showLabel value={search} onChange={setSearch} onSearch={onSearch} label="Search quotations"
        placeholder={kind==='token'?'Company or quotation reference':'Company, auction or quotation reference'}/>
      <SearchableSelect label="Quotation status" placeholder="All statuses" value={status}
        options={Object.entries(labels).filter(([key])=>key!=='superseded'&&(admin||key!=='not_prepared'))
          .map(([id,label])=>({id,primary:label}))}
        onChange={value=>{setStatus(value);setPage(0);}}/>
    </div>
    {selectionError && <p role="alert">{selectionError}</p>}
    {error?<p role="alert">{error} <button type="button" className={button} onClick={()=>setRetry(retry+1)}>Retry</button></p>:
      !list?<p role="status">Loading quotations…</p>:!list.rows.length?<div className="rounded-lg border border-dashed p-4 text-sm text-slate-700">
        {query||status||page>0?<p>No quotations match these filters.</p>:<p>{kind==='token'
          ?admin?'No token purchase quotations yet. Create a quotation for a company to purchase auction tokens in advance.'
            :'No token purchase quotations are available for your company yet.'
          :admin?'No service quotations yet. A quotation is associated when a tender or direct auction is submitted.'
            :'No service quotations are available for your company yet.'}</p>}
      </div>:
      <div className="overflow-auto"><table className="w-full text-left text-sm">
        <thead className="bg-slate-100"><tr>{['Subject / company','Quotation','Status','Amount','Issue / validity','Next action'].map(label=><th key={label} scope="col" className="p-2">{label}</th>)}</tr></thead>
        <tbody className="divide-y">{list.rows.map(row=><tr key={row.id} className="[&_td]:p-2">
          <td><strong>{title(row)}</strong><div className="text-slate-600">{[row.company_name,reference(row)].filter(Boolean).join(' · ')}</div></td>
          <td>{row.reference??'—'}</td><td>{labels[row.status]}</td><td className="whitespace-nowrap">{money(row.feePaise)}
            {row.token_quantity&&<div className="text-slate-600">{grouping.format(row.token_quantity)} tokens</div>}</td>
          <td>{row.issued_at?date(row.issued_at):'—'}{row.expires_at&&<div className="text-slate-600">Until {date(row.expires_at)}</div>}</td>
          <td><div className="mb-1 text-xs text-slate-600">{nextAction(row.status,admin,false)}</div>
            <button type="button" className={button} disabled={selecting} onClick={()=>void select(row.id)}>View quotation</button></td>
        </tr>)}</tbody>
      </table></div>}
    {(page>0||list?.more) && <div className="flex items-center gap-3">
      <button type="button" className={button} disabled={page===0||!list} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page+1}</span>
      <button type="button" className={button} disabled={!list?.more} onClick={()=>setPage(page+1)}>Next</button>
    </div>}
  </section>;
}

type Company={id:string;name:string;email:string;unitPricePaise:number};
function TokenQuotationForm({title,endpoint,onCreated}:{title:string;endpoint:string;onCreated:(id:string)=>Promise<void>}) {
  const [open,setOpen]=useState(false);
  const [search,setSearch]=useState('');
  const [companies,setCompanies]=useState<Company[]>([]);
  const [company,setCompany]=useState<Company>();
  const [quantity,setQuantity]=useState('');
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [searchError,setSearchError]=useState('');
  const [confirm,setConfirm]=useState(false);
  const attempt=useRef<{key:string;signature:string}|null>(null);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController();
    setLoading(true);setSearchError('');
    const timer=window.setTimeout(()=>{
      load<Company[]>(endpoint+'/token-companies?q='+encodeURIComponent(search),{signal:controller.signal})
        .then(rows=>{if(!controller.signal.aborted)setCompanies(rows);})
        .catch(failure=>{if(!controller.signal.aborted)setSearchError(failure.message);})
        .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    },180);
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[endpoint,open,search]);
  const count=/^\d{1,16}$/.test(quantity)?Number(quantity):0;
  const calculated=company&&Number.isSafeInteger(count)&&count>0?BigInt(company.unitPricePaise)*BigInt(count):null;
  const total=calculated!==null&&calculated<=BigInt(Number.MAX_SAFE_INTEGER)?Number(calculated):undefined;
  const options=company&&!companies.some(item=>item.id===company.id)?[company,...companies]:companies;
  const save=async()=>{
    if (!company||total===undefined||busy) return;
    const signature=company.id+'|'+count+'|'+company.unitPricePaise;
    if (attempt.current?.signature!==signature) attempt.current={key:crypto.randomUUID(),signature};
    setBusy(true);setError('');
    try {
      const data=await load<{id:string}>(endpoint+'/token',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({organizationId:company.id,quantity:count,operationId:attempt.current.key,expectedUnitPricePaise:company.unitPricePaise})});
      await onCreated(data.id);
    } catch (failure) {setError(failure instanceof Error?failure.message:'Unable to prepare quotation.');}
    finally {setBusy(false);setConfirm(false);}
  };
  return <div>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{title}</h1>
      <button type="button" className={open?button:primary} onClick={()=>setOpen(!open)} aria-expanded={open}>Create Token Purchase Quotation</button>
    </header>
    {open&&<form className="mt-3 grid items-start gap-3 rounded-lg border p-3 sm:grid-cols-2" onSubmit={event=>{event.preventDefault();if(total!==undefined)setConfirm(true);}}>
      <SearchableSelect options={options.map(item=>({id:item.id,primary:item.name,secondary:`${item.email} · ${item.id}`}))}
        value={company?.id??''} onChange={id=>setCompany(options.find(item=>item.id===id))} label="Customer company"
        placeholder="Search by company, email or reference" onQueryChange={setSearch} loading={loading} disabled={busy}
        emptyMessage="No companies with an agreed fee match. Try a different search."/>
      <label className="text-sm font-semibold">Token quantity
        <input className={field+' mt-1 block w-full'} inputMode="numeric" value={quantity} maxLength={16}
          onChange={event=>setQuantity(event.target.value)} disabled={busy} required/>
        {quantity&&calculated===null?<span className="font-normal text-slate-600">{!count||!Number.isSafeInteger(count)?'Enter a positive whole number.':''}</span>:null}
      </label>
      {(searchError||error)&&<p role="alert" className="sm:col-span-2 text-sm text-red-800">{error||searchError}</p>}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <span className="text-sm">Unit price {money(company?.unitPricePaise)} · <strong>Total {money(total)}</strong></span>
        <button type="submit" className={primary} disabled={total===undefined||busy}>Review purchase quotation</button>
      </div>
      {calculated!==null&&total===undefined&&<p role="alert" className="text-sm text-red-800">Reduce the token quantity. The total is above the supported range.</p>}
    </form>}
    <ConfirmModal isOpen={confirm} title="Prepare token purchase quotation" isLoading={busy}
      message={`${company?.name??''} · ${grouping.format(count)} tokens · ${money(total)} total. The draft can be reviewed before issuing.`}
      onConfirm={()=>void save()} onCancel={()=>setConfirm(false)}/>
  </div>;
}

const actions={draft:'Prepare draft',issue:'Issue quotation',accept:'Accept quotation'} as const;
type Action=keyof typeof actions;
type Command={action:Action;revision:number;operationId:string;reason:string;validityDays?:number;termsVersion?:string;acknowledged:boolean};
function QuotationDetail({endpoint,admin}:{endpoint:string;admin:boolean}) {
  const [detail,setDetail]=useState<Detail>();
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [reload,setReload]=useState(0);
  const [reason,setReason]=useState('');
  const [days,setDays]=useState('');
  const [ack,setAck]=useState<number|null>(null);
  const [confirm,setConfirm]=useState<Command|null>(null);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    load<Detail>(endpoint,{signal:controller.signal}).then(data=>{if(!controller.signal.aborted)setDetail(data);})
      .catch(failure=>{if(!controller.signal.aborted)setError(failure.message);});
    return ()=>controller.abort();
  },[endpoint,reload]);
  if (!detail) return error?<p role="alert">{error} <button type="button" className={button} onClick={()=>setReload(reload+1)}>Retry</button></p>:<p role="status">Loading quotation…</p>;
  const latest=detail.versions[0];
  const activeAgreement=detail.versions.find(version=>version.status==='accepted');
  const action=(value:Action)=>{
    setError('');
    setConfirm({action:value,revision:latest?.revision??0,operationId:crypto.randomUUID(),reason,
      validityDays:days===''?undefined:Number(days),termsVersion:latest?.termsVersion,acknowledged:ack===latest?.revision});
  };
  const save=async()=>{
    if (!confirm||busy) return;
    setBusy(true);setError('');setNotice('');
    try {
      await load(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(confirm)});
      setNotice('Quotation updated.');setAck(null);setReason('');setDays('');
    } catch (failure) {setError(failure instanceof Error?failure.message:'Unable to update the quotation.');}
    finally {setBusy(false);setConfirm(null);setReload(current=>current+1);}
  };
  return <section className={panel}>
    <h1 className="text-2xl font-bold">{detail.row.token_quantity?'Token purchase quotation':'Service quotation'}{detail.row.reference?' · '+detail.row.reference:''}
      {!detail.row.token_quantity&&<ContextHelp term="service quotation">The NexTrade fee for one auction is separate from the buyer’s procurement value.</ContextHelp>}
    </h1>
    <p>{[detail.row.company_name,title(detail.row),reference(detail.row)].filter(Boolean).join(' · ')}</p>
    <div className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
      <div>{detail.row.token_quantity?'Quoted unit price':'Company agreed fee'} <strong className="block">{money(detail.row.token_quantity?latest?.fee_paise:detail.currentFeePaise)}</strong></div>
      <div>Quotation total <strong className="block">{money(latest?.totalPaise)}</strong>
        {detail.row.token_quantity&&<p className="text-sm">{grouping.format(detail.row.token_quantity)} tokens</p>}</div>
      <div>Current version <strong className="block">{latest?`v${latest.revision} · ${labels[latest.status]}`:'Awaiting draft'}</strong>
        {latest?.expires_at && <p className="text-sm">Valid until {date(latest.expires_at)}</p>}</div>
    </div>
    <p className="text-sm font-semibold">{detail.blocked??nextAction(latest?.status??'not_prepared',admin,detail.mayAccept)}</p>
    {activeAgreement && activeAgreement.revision!==latest?.revision && <p>The accepted version {activeAgreement.revision} remains in effect until the replacement is accepted.</p>}
    {latest && <a className={button} href={endpoint+'/'+latest.revision+'/pdf'}>Download quotation PDF</a>}
    {activeAgreement&&<Link className={button}
      to={admin?`/admin/billing/payments/company/${encodeURIComponent(detail.row.organization_id)}/quote/${encodeURIComponent(detail.row.id)}/${activeAgreement.revision}`:
        `/customer/billing/payments?quote=${encodeURIComponent(detail.row.id)}&revision=${activeAgreement.revision}`}>
      View payment record
    </Link>}
    {detail.row.auction_id&&detail.row.status==='cancelled'&&<Link className={button} to={admin
      ?'/admin/billing/refunds/company/'+encodeURIComponent(detail.row.organization_id)
      :'/customer/auctions/'+encodeURIComponent(detail.row.auction_id)}>Review cancellation and refund options</Link>}
    {admin && detail.row.status!=='cancelled' && <fieldset className="space-y-2" disabled={busy}>
      {latest?.status==='draft' && <div className="flex flex-wrap items-end gap-3">
        <label>Validity days <ContextHelp term="quotation validity">Elapsed days from issuing the offer until acceptance closes.</ContextHelp>
          <input className={field+' block'} type="number" min={1} step={1} placeholder={String(detail.validityDays)}
            value={days} onChange={event=>setDays(event.target.value)}/></label>
        <button type="button" className={primary} onClick={()=>action('issue')}>Issue quotation</button>
      </div>}
      {latest && <label className="block">Reason for revision or replacement
        <textarea className={field+' block w-full'} maxLength={1000} value={reason} onChange={event=>setReason(event.target.value)}/>
      </label>}
      <button type="button" className={latest?button:primary} onClick={()=>action('draft')}>
        {!latest?'Prepare draft':activeAgreement?'Prepare replacement':'Refresh draft snapshot'}
      </button>
    </fieldset>}
    {!admin && latest?.status==='issued' && <div className="space-y-2">
      {detail.creditPreview?.capacity&&detail.creditPreview.due_at?
        <p className="text-sm">If pay-later is approved, the deadline is measured from acceptance. Accepting now would set it to {date(detail.creditPreview.due_at)}.</p>:null}
      <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">Quotation terms · {latest.termsVersion}</summary>
        {latest.terms.map(term=><p key={term} className="mt-2 text-sm">{term}</p>)}</details>
      {detail.mayAccept?<><label className="flex items-start gap-2"><input type="checkbox" checked={ack===latest.revision}
        onChange={event=>setAck(event.target.checked?latest.revision:null)}/>
        I accept this exact quotation version and its terms on behalf of my company.</label>
        <button type="button" className={primary} disabled={ack!==latest.revision} onClick={()=>action('accept')}>Review and accept</button></>:
        <p>An authorized billing contact must accept this quotation.</p>}
    </div>}
    {activeAgreement&&detail.row.token_quantity===null&&
      <ArrangementPanel key={activeAgreement.revision} id={detail.row.id} revision={activeAgreement.revision} admin={admin}/>}
    {latest && <details className="rounded-lg border p-3"><summary className="cursor-pointer font-semibold">Quotation history</summary>
      <ul className="mt-2 max-h-80 divide-y overflow-auto text-sm">
        {detail.versions.map(version=><li key={version.revision} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>Version {version.revision} · {labels[version.status]} · {money(version.totalPaise)}
            {version.accepted_at && ' · Accepted '+date(version.accepted_at)}</span>
          <a className={button} href={endpoint+'/'+version.revision+'/pdf'}>Download v{version.revision} PDF</a>
        </li>)}
      </ul></details>}
    {error && <p role="alert" className="text-red-800">{error}</p>}{notice && <p role="status" className="text-green-800">{notice}</p>}
    <ConfirmModal isOpen={!!confirm} title={confirm?actions[confirm.action]:''} isLoading={busy}
      message={confirm?`${detail.row.company_name} · ${confirm.action==='draft'?money(detail.currentFeePaise)+' current unit price':money(latest?.totalPaise)+' total'}.
        ${confirm.action==='accept'?`Accept version ${confirm.revision} under ${confirm.termsVersion}. Payment is recorded separately.`:title(detail.row)}`:''}
      onConfirm={()=>void save()} onCancel={()=>setConfirm(null)}/>
  </section>;
}
