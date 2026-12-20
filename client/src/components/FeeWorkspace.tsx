import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ConfirmModal } from './ConfirmModal';
import { SearchInput } from './SearchInput';
import { SearchableSelect } from './SearchableSelect';
import { BillingAmountInput } from './BillingAmountInput';
import { ContextHelp } from './ContextHelp';
import { tenderTimeLabel } from '../types/tender-schedule';
import { feeActivityChanged } from '../hooks/useNotifications';
import { BillingHeading, BillingStatus, billingButton, billingFocus, billingPanel } from './BillingPresentation';

const statuses: Record<string,string> = {initial:'Initial agreement required',protected:'Fee protected',revision_window:'Revision window open',
  awaiting_response:'Awaiting response',resolution_required:'Resolution required',suspended:'Future cash and credit commitments suspended',pending:'Pending offer'};
const actions = {propose:'Send proposal',counter:'Send counteroffer',accept:'Accept fee',reject:'Reject offer',renew:'Renew current fee',suspend:'Suspend future commitments'};
type Action = keyof typeof actions;
type FeeCommand = {action:Action;operationId:string;offerId?:number;amount:string;reason:string;termsVersion:string;
  acknowledged:boolean;responseDays:number;historyVersion:number};
type Offer = {id:number;party:'admin'|'customer';fee_paise:number;reason:string;deadline:number;status:string;actor_name:string;
  created_at:number;previous_fee_paise?:number|null};
type Account = {
  company:{name:string;id:string}; phase:string; contactReady:boolean; canAct:boolean; historyVersion:number;
  activated:boolean; isContact:boolean; activeContacts:{name:string;email:string;self:boolean}[];
  latestOffer?:{status:string;party:'admin'|'customer'}; supportEmail?:string;supportPhone?:string;
  termsVersion:string; terms:string; protectionEnds:number|null; windowEnds:number|null; defaultFee:number|null;
  agreement?:{revision:number;fee_paise:number;effective_at:string;terms_version:string}; pending?:Offer; offers?:Offer[];
  agreements?:{revision:number;fee_paise:number;effective_at:string;terms_version:string;accepting_contact:string;previous_fee_paise:number|null}[];
  events?:{id:number;action:string;reason:string;recorded_at:number;actor_name:string|null}[];
};
type Company = {id:string;name:string;email:string;phase:string;fee_paise:number|null;offered_fee:number|null;party:string|null;deadline:number|null;contactReady:boolean};
const summaryOptions=[
  ['initial','Initial agreement required'],['active','Active agreements'],['customer_response','Awaiting customer response'],
  ['admin_response','Awaiting Admin response'],['resolution_required','Resolution required'],['suspended','Commercial suspension'],
] as const;
type Directory = {companies:Company[];more:boolean;summary:Record<(typeof summaryOptions)[number][0],number>};
const date = (value:number|string) => tenderTimeLabel(typeof value==='number'?new Date(value).toISOString():value);
const rupees = (paise:number) => {
  const units = BigInt(Math.abs(paise));
  return (paise<0?'-':'')+(units/100n).toString()+'.'+(units%100n).toString().padStart(2,'0');
};
const indianInteger = new Intl.NumberFormat('en-IN');
const money = (value:number|null|undefined) => {
  if (value==null) return '—';
  const units = BigInt(Math.abs(value));
  return (value<0?'-':'')+'₹'+indianInteger.format(units/100n)+'.'+(units%100n).toString().padStart(2,'0');
};
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50';
const field = 'w-full rounded-lg border border-slate-300 p-2';
const primary = 'inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50';
const panel = 'rounded-xl border border-slate-200 bg-white p-4 sm:p-5';

function useFeeRefresh(realm:'admin'|'customer', refresh:()=>void, enabled=true, company?:string) {
  useEffect(()=>{
    if (!enabled) return;
    let queued:number|undefined;
    const schedule=()=>{
      window.clearTimeout(queued);
      queued=window.setTimeout(refresh,180);
    };
    const change=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if (detail?.realm===realm && (!company||!detail.company||company===detail.company)) schedule();
    };
    const visible=()=>{if(document.visibilityState==='visible') schedule();};
    const timer=window.setInterval(visible,60_000);
    window.addEventListener(feeActivityChanged,change);
    window.addEventListener('focus',schedule);
    document.addEventListener('visibilitychange',visible);
    return ()=>{
      window.clearTimeout(queued);
      window.clearInterval(timer);
      window.removeEventListener(feeActivityChanged,change);
      window.removeEventListener('focus',schedule);
      document.removeEventListener('visibilitychange',visible);
    };
  },[enabled,realm,refresh,company]);
}

function directoryAction(row:Company) {
  if (row.party==='customer') return 'Review counteroffer';
  if (row.phase==='resolution_required') return 'Resolve negotiation';
  if (row.party==='admin') return 'Review proposal';
  if (row.phase==='initial') return row.contactReady?'Create proposal':'Complete setup';
  return 'View agreement';
}

function directoryStatus(row:Company) {
  if (row.phase==='suspended') return <BillingStatus tone="restricted">Commercial suspension</BillingStatus>;
  if (row.phase==='resolution_required') return <BillingStatus tone="attention">Resolution required</BillingStatus>;
  if (row.party) return <BillingStatus tone="attention">{row.party==='admin'?'Awaiting customer response':'Awaiting Admin response'}</BillingStatus>;
  return <BillingStatus tone={row.phase==='protected'?'success':'neutral'}>{statuses[row.phase]??row.phase}</BillingStatus>;
}

async function json<T>(url:string, options?:RequestInit):Promise<T> {
  const res = await fetch(url,options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to load fee agreements.');
  return data;
}

export function AdminFeeWorkspace() {
  const [params,setParams] = useSearchParams();
  const company = params.get('company');
  const [query,setQuery] = useState('');
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState(params.get('status')??'');
  const [page,setPage] = useState(0);
  const [list,setList] = useState<Directory>();
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState('');
  const [reload,setReload] = useState(0);
  const refresh=useCallback(()=>setReload(value=>value+1),[]);
  useFeeRefresh('admin',refresh,!company);
  const onSearch = useCallback((value:string)=>{setSearch(value);setPage(0);},[]);
  useEffect(()=>{
    if (company) return;
    const request = new AbortController();
    setLoading(true);
    setError('');
    json<Directory>('/api/admin/billing/fees?'+new URLSearchParams({q:search,status:filter,page:String(page)}),
      {signal:request.signal}).then(result=>{if(!request.signal.aborted) setList(result);})
      .catch(reason=>{if(!request.signal.aborted) setError(reason.message);})
      .finally(()=>{if(!request.signal.aborted) setLoading(false);});
    return ()=>request.abort();
  },[company,filter,search,page,reload]);
  if (company) return <section className="space-y-4">
    <button type="button" className={button} onClick={()=>setParams({})}>All companies</button>
    <FeeWorkspace key={company} endpoint={'/api/admin/billing/fees/'+encodeURIComponent(company)} admin />
  </section>;
  return <section className="min-w-0 space-y-4 text-slate-900">
    <BillingHeading title="Fee agreements" description="Manage company onboarding, negotiated fees and outstanding responses."/>
    {list && <div role="group" aria-label="Fee agreement summary" className={billingPanel+' grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6'}>
      {summaryOptions.map(([key,label])=><button type="button" key={key} aria-pressed={filter===key}
        onClick={()=>{setFilter(filter===key?'':key);setPage(0);}}
        className={`grid min-w-0 grid-rows-[minmax(2rem,1fr)_auto] items-start gap-1 border border-slate-100 px-3 py-2.5 text-left hover:bg-blue-50 ${billingFocus} focus-visible:-outline-offset-2 ${filter===key?'bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-500':'text-slate-800'}`}>
        <span className="text-xs font-semibold leading-tight">{label}</span>
        <span className={'text-xl font-bold tabular-nums '+(list.summary[key]>0&&(key==='admin_response'||key==='resolution_required')?'text-amber-800':'')}>{list.summary[key]}</span>
      </button>)}</div>}
    <div className="grid items-end gap-3 sm:grid-cols-2">
      <SearchInput showLabel value={query} onChange={setQuery} onSearch={onSearch} label="Search companies" placeholder="Company name, email or ID" />
      <SearchableSelect label="Commercial status" placeholder="All commercial statuses" value={filter}
        options={[...summaryOptions,['protected','Fee protected'],['revision_window','Revision window open']].map(([id,label])=>({id,primary:label}))}
        onChange={value=>{setFilter(value);setPage(0);}}/>
    </div>
    {error ? <div role="alert">{error} <button type="button" className={button} onClick={()=>setReload(reload+1)}>Retry</button></div> :
      !list || loading ? <p role="status" className={panel}>Loading companies…</p> : list.companies.length===0 ?
      <div className={panel}><p>No companies match these filters.</p><button type="button" className={button+' mt-3'} onClick={()=>{setQuery('');setSearch('');setFilter('');setPage(0);}}>Clear filters</button></div> :
      <div className={billingPanel+' overflow-x-auto '+billingFocus} tabIndex={0} role="region" aria-label="Fee agreement directory">
        <table className="w-full min-w-[49rem] text-left text-sm"><thead><tr className="bg-table-head text-xs text-slate-700">
          {['Company','Commercial status','Agreed fee','Proposed fee','Next response','Deadline','Action'].map((label,index)=><th key={label} scope="col" className={'whitespace-nowrap px-3 py-2.5 '+([2,3,6].includes(index)?'text-right':'')}>{label}</th>)}
        </tr></thead><tbody>{list.companies.map(row=><tr key={row.id} className="border-t border-slate-200 hover:bg-slate-50 [&>td]:px-3 [&>td]:py-2.5">
          <th scope="row" className="px-3 py-2.5"><div className="font-semibold text-slate-950">{row.name}</div>
            <div className="break-all text-xs font-normal leading-snug text-slate-600">{row.email}<br/>{row.id}</div></th>
          <td>{directoryStatus(row)}</td>
          <td className="whitespace-nowrap text-right font-semibold tabular-nums">{row.fee_paise===null?<span aria-label="No agreed fee" className="text-slate-500">—</span>:money(row.fee_paise)}</td>
          <td className="whitespace-nowrap text-right tabular-nums">{row.offered_fee===null?<span aria-label="No proposed fee" className="text-slate-500">—</span>:money(row.offered_fee)}</td>
          <td className="text-xs text-slate-700">{row.party==='admin'?'Billing contact':row.party==='customer'?'NexTrade Operations':'—'}</td>
          <td className="text-xs leading-snug text-slate-700">{row.deadline ? date(row.deadline) : '—'}</td>
          <td className="text-right"><button type="button" className={billingButton+' whitespace-nowrap'} onClick={()=>setParams({company:row.id})}>{directoryAction(row)}</button></td>
        </tr>)}</tbody></table>
      </div>}
    <Pagination page={page} more={Boolean(list?.more)} onPage={setPage}/>
  </section>;
}

function Pagination({page,more,onPage}:{page:number;more:boolean;onPage:(page:number)=>void}) {
  return (page>0||more) && <nav aria-label="Pagination" className="flex items-center gap-3">
    <button type="button" className={button} disabled={!page} onClick={()=>onPage(page-1)}>Previous</button>
    <span>Page {page+1}</span>
    <button type="button" className={button} disabled={!more} onClick={()=>onPage(page+1)}>Next</button>
  </nav>;
}

function Status({label}:{label:string}) {
  return <span className="inline-block rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-800">{label}</span>;
}

function nextStep(account:Account,admin:boolean) {
  if (account.phase==='suspended') return 'New cash and pay-later commitments are suspended. Existing authorized commitments, procurement records and reports remain available.';
  if (account.phase==='resolution_required') return admin?'Choose whether to keep the existing fee or suspend future cash and pay-later commitments.':'NexTrade Operations will confirm how your company’s existing fee will continue.';
  if (account.latestOffer?.status==='pending') {
    if (account.latestOffer.party==='customer') return 'The company counteroffer is awaiting a response from NexTrade Operations.';
    return admin?'An authorized company billing contact can review the proposal and respond.':account.isContact
      ? 'Review the fee and terms, then accept, counter or reject the proposal.'
      : 'Your company’s authorized billing contacts can respond to the proposal.';
  }
  if (account.agreement) return account.phase==='revision_window'?'NexTrade Operations may propose a revised fee during this window. The current fee continues until mutual agreement.':'Your agreed fee applies to eligible future quotations.';
  if (!account.activated) return 'Complete buyer account activation before assigning a billing contact.';
  if (!account.contactReady) return admin?'Verify the company’s designation and select an active employee.':'NexTrade Operations needs to confirm and designate an authorized billing contact for your company.';
  if (account.latestOffer?.status==='rejected') return 'The previous offer was rejected. NexTrade Operations can send a new proposal for review.';
  if (account.latestOffer?.status==='expired') return 'The previous offer expired. NexTrade Operations can send a new proposal with a fresh deadline.';
  return admin?'Issue the initial service fee proposal for the company’s billing contacts to review.':'NexTrade Operations will send the initial service fee proposal to your company’s authorized billing contacts.';
}

function Onboarding({account,admin}:{account:Account;admin:boolean}) {
  const status=account.latestOffer?.status;
  const stages=[
    {label:'Company registration, approval and activation',state:account.activated?'Complete':'Awaiting account activation'},
    {label:'Authorized billing contact',state:account.contactReady?'Complete':'Awaiting designation'},
    {label:'Initial fee proposal',state:status?'Issued':'Awaiting proposal'},
    {label:'Response',state:status==='pending' ? (account.latestOffer?.party==='customer'?'Awaiting NexTrade Operations':'Awaiting billing contact') :
      status==='rejected'?'Offer rejected':status==='expired'?'Offer expired':'Awaiting proposal'},
    {label:'Company agreement',state:'Awaiting mutual acceptance'},
  ];
  return <details className={panel+' space-y-3'}>
    <summary className="cursor-pointer text-sm font-semibold">Onboarding progress</summary>
    <ol className="divide-y">{stages.map(step=><li key={step.label} className="flex flex-wrap items-center justify-between gap-1 py-2 text-sm">
      <span>{step.label}</span><Status label={step.state}/>
    </li>)}</ol>
    {!admin && <p className="text-xs text-slate-600">Procurement access opens when your company completes its initial fee agreement.</p>}
  </details>;
}

function TermsReader({version,content,onClose}:{version:string;content:string;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>{if(element?.open) element.close();};
  },[]);
  const headings=['Review status','Service and account responsibilities','Company fee and revisions','Auction quotations and payment','Records and support'];
  return <dialog ref={dialog} aria-labelledby="fee-terms-title" className="w-[min(40rem,calc(100vw-2rem))] rounded-xl p-0 shadow-xl backdrop:bg-slate-950/60"
    onCancel={event=>{event.preventDefault();onClose();}}>
    <div className="flex items-start justify-between gap-3 border-b p-4 sm:p-5">
      <div><h2 id="fee-terms-title" className="text-lg font-bold">Company fee terms</h2><p className="text-sm text-slate-600">Version {version}</p></div>
      <button type="button" className={button} onClick={onClose}>Close</button>
    </div>
    <div tabIndex={0} aria-label="Terms content" className="max-h-[60vh] space-y-4 overflow-auto p-4 text-sm leading-6 sm:p-5">
      {content.split('\n\n').map((paragraph,index)=><section key={index}>
        {headings[index] && <h3 className="font-semibold">{headings[index]}</h3>}<p className="whitespace-pre-wrap">{paragraph}</p>
      </section>)}
    </div>
  </dialog>;
}

function FeeHistory({account,page,searching,onPage,onSearch,termsPath}:{account:Account;page:number;searching:boolean;
  onPage:(page:number)=>void;onSearch:(value:string)=>void;termsPath:string}) {
  const [view,setView]=useState<'agreements'|'offers'|'events'>('offers');
  const [query,setQuery]=useState('');
  const names={agreements:'Agreement versions',offers:'Offers',events:'Activity'};
  const rows=account[view]??[];
  const headings=view==='agreements'?['Version and fee','Effective','Accepted by','Terms']:
    view==='offers'?['Offer and amount','Status','Submitted / response due','Actor and reason']:['Activity','When','Actor','Reason'];
  return <details className={panel+' space-y-3'} aria-label="Company fee history">
    <summary className="cursor-pointer text-sm font-semibold">Agreement and negotiation history</summary>
    <div className="flex flex-wrap gap-2">{(Object.keys(names) as (keyof typeof names)[]).map(key=>
      <button type="button" key={key} aria-pressed={key===view} className={key===view?primary:button}
        onClick={()=>{setView(key);onPage(0);}}>{names[key]}</button>)}</div>
    <SearchInput value={query} onChange={setQuery} onSearch={onSearch} label="Search fee history" placeholder="Search by actor, status or record details" loading={searching}/>
    {searching ? <p role="status" className="text-sm text-slate-600">Searching fee history…</p> :
      !rows.length ? <p className="text-sm text-slate-600">{query?'No matching history records.':view==='agreements'?'Agreement versions appear after mutual acceptance.':
      view==='offers'?'Proposals and counteroffers appear here after the first offer is sent.':'Decisions, renewals and other fee activity appear here.'}</p> :
      <div role="region" aria-label={names[view]+' history'} tabIndex={0} className="max-h-96 overflow-auto rounded-lg border">
        <table className="w-full text-left text-sm"><thead className="sticky top-0 bg-slate-100"><tr>
          {headings.map(item=><th scope="col" key={item} className="p-2">{item}</th>)}
        </tr></thead><tbody className="divide-y [&_td]:p-2 [&_td]:align-top">
          {view==='agreements' && account.agreements?.slice(0,20).map(row=><tr key={row.revision}>
            <td><strong>Version {row.revision}</strong><div>{row.previous_fee_paise!=null&&money(row.previous_fee_paise)+' → '}{money(row.fee_paise)}</div></td>
            <td>{date(row.effective_at)}</td><td>{row.accepting_contact || 'Billing contact'}</td>
            <td className="space-y-1">
              <a className="block font-semibold text-blue-800 underline underline-offset-2"
                href={termsPath+'/agreements/'+row.revision+'/terms'}>{row.terms_version}</a>
              <a className="block text-blue-800 underline underline-offset-2"
                href={termsPath+'/agreements/'+row.revision+'/confirmation.pdf'}>Download agreement PDF</a>
            </td>
          </tr>)}
          {view==='offers' && account.offers?.slice(0,20).map(row=><tr key={row.id}>
            <td><strong>{row.party==='admin'?'NexTrade proposal':'Company counteroffer'}</strong>
              <div>{row.previous_fee_paise!=null&&money(row.previous_fee_paise)+' → '}{money(row.fee_paise)}</div></td>
            <td><Status label={row.status.charAt(0).toUpperCase()+row.status.slice(1)}/></td>
            <td>{date(row.created_at)}<div className="text-slate-600">Due {date(row.deadline)}</div></td>
            <td className="max-w-56 break-words">{row.actor_name||'—'}{row.reason&&<div className="text-slate-600">{row.reason}</div>}</td>
          </tr>)}
          {view==='events' && account.events?.slice(0,20).map(row=><tr key={row.id}>
            <td className="capitalize">{row.action.replace(/_/g,' ')}</td><td>{date(row.recorded_at)}</td>
            <td>{row.actor_name||'—'}</td><td className="max-w-56 break-words">{row.reason||'—'}</td>
          </tr>)}
        </tbody></table>
      </div>}
    {!searching && <Pagination page={page} more={rows.length>20} onPage={onPage}/>}
  </details>;
}

export function FeeWorkspace({endpoint='/api/customer/billing',admin=false,onAgreed}:{
  endpoint?:string;admin?:boolean;onAgreed?:()=>void;
}) {
  const [account,setAccount] = useState<Account>();
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [page,setPage] = useState(0);
  const [historySearch,setHistorySearch] = useState('');
  const [historyReady,setHistoryReady] = useState('');
  const historyRequest = new URLSearchParams({page:String(page),historySearch}).toString();
  const searchHistory=useCallback((value:string)=>{
    const next=value.trim().slice(0,120);
    if(next!==historySearch){setHistorySearch(next);setPage(0);}
  },[historySearch]);
  const [reload,setReload] = useState(0);
  const [amount,setAmount] = useState('');
  const [days,setDays] = useState('7');
  const [reason,setReason] = useState('');
  const [reading,setReading] = useState(false);
  const [acknowledged,setAcknowledged] = useState('');
  const [confirm,setConfirm] = useState<{command:FeeCommand;message:string}|null>(null);
  const [attempt,setAttempt] = useState<{signature:string;operationId:string}|null>(null);
  const [busy,setBusy] = useState(false);
  const refresh=useCallback(()=>setReload(value=>value+1),[]);
  useFeeRefresh(admin?'admin':'customer',refresh,!confirm&&!busy,admin?account?.company.id:undefined);
  useEffect(()=>{
    const controller = new AbortController();
    json<Account>(endpoint+'?'+historyRequest,{signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted){setAccount(result);setHistoryReady(historyRequest);}})
      .catch(reason=>{if(!controller.signal.aborted) setError(reason.message);});
    return ()=>controller.abort();
  },[endpoint,historyRequest,reload]);
  useEffect(()=>{if(account?.agreement) onAgreed?.();},[account?.agreement,onAgreed]);
  if (!account) return error ? <div role="alert">{error} <button type="button" className={button} onClick={()=>{setError('');setReload(reload+1);}}>Retry</button></div> : <p role="status">Loading fee agreement…</p>;
  const pending = account.pending;
  const ackKey = account.termsVersion+':'+pending?.id;
  const accepted = acknowledged===ackKey;
  const opposing = account.canAct && pending && pending.party!==(admin?'admin':'customer');
  const mayPropose = admin && account.contactReady && !pending && ['initial','revision_window'].includes(account.phase);
  const mayResolve = admin && ['resolution_required','suspended'].includes(account.phase);
  const prepare = (action:Action) => {
    setError('');
    const offered = action==='propose'||action==='counter';
    if (offered && (!/^\d+(?:\.\d{1,2})?$/.test(amount.trim()) || Number(amount)<=0)) {setError('Enter a positive fee with up to two decimal places.');return;}
    if (offered && admin && !/^[1-9]\d*$/.test(days)) {setError('Enter a positive whole number of response days.');return;}
    const signature=JSON.stringify([action,amount,days,reason,accepted,account.historyVersion,pending?.id]);
    const operationId=attempt?.signature===signature ? attempt.operationId : crypto.randomUUID();
    setAttempt({signature,operationId});
    const command = {action,operationId,offerId:pending?.id,amount,reason,termsVersion:account.termsVersion,
      acknowledged:accepted,responseDays:admin?Number(days):7,historyVersion:account.historyVersion};
    const consequence = action==='accept' ? money(pending?.fee_paise)+' per auction under '+account.termsVersion :
      offered ? '₹'+amount.trim()+' per auction' : action==='suspend' ? 'Future cash and credit commitments will be restricted' :
      action==='renew' ? 'Keep '+money(account.agreement?.fee_paise)+' per auction and start a new 30-day protection period' :
      'Decline the pending '+money(pending?.fee_paise)+' offer';
    setConfirm({command,message:account.company.name+' · '+consequence+'.'});
  };
  const submit = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await json(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(confirm.command)});
      setNotice('Fee activity saved.');
      setReason('');
      setAmount('');
      setAcknowledged('');
      setPage(0);
      if (confirm.command.action==='accept') onAgreed?.();
    } catch (reason) {setError(reason instanceof Error?reason.message:'Unable to save fee activity.');}
    finally {setBusy(false);setConfirm(null);setReload(value=>value+1);}
  };
  return <section className="space-y-4 text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
      <div className="min-w-0 break-words"><p className="text-sm font-medium text-slate-600">{account.company.name}{admin?' · '+account.company.id:''}</p>
        <h1 className="text-2xl font-bold tracking-tight">{account.agreement||admin?'Company fee agreement':'Set up your company fee agreement'}</h1>
      </div>
      <button type="button" aria-label="Refresh fee activity" title="Refresh fee activity"
        className="inline-grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-200 focus-visible:outline focus-visible:outline-blue-700"
        onClick={()=>{setError('');refresh();}}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M20 7v5h-5M4 17v-5h5M5.5 8a7 7 0 0 1 11.8-2L20 12M4 12l2.7 6A7 7 0 0 0 18.5 16"/>
        </svg>
      </button>
    </header>
    <div className="min-w-0 space-y-3">
        <section className={panel+' space-y-3'} aria-label="Company commercial status">
          <h2 className="text-lg font-bold">{statuses[account.phase]}</h2>
          <p className="text-sm leading-6 text-slate-700">{nextStep(account,admin)}
            {account.phase==='suspended' && <ContextHelp term="commercial suspension">Existing authorized commitments and the current agreed price remain in place. Suspension applies to future cash and credit commitments.</ContextHelp>}
          </p>
          {admin&&!account.contactReady && <Link className={primary}
            to={'/admin/settings/companies?contacts='+encodeURIComponent(account.company.id)}>Manage Billing Contacts</Link>}
          {account.agreement && <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
            <div><p className="text-sm font-semibold">Agreed service fee per auction
              <ContextHelp term="service fee per auction">The flat NexTrade service fee for one auction. This agreement sets your company’s rate. An individual quotation establishes an auction obligation.</ContextHelp></p>
              <p className="text-3xl font-bold text-blue-950">{money(account.agreement.fee_paise)}</p>
              <p className="mt-1 text-sm">Effective {date(account.agreement.effective_at)}</p>
              <p className="text-xs text-slate-600">Agreement {account.agreement.revision} · {account.agreement.terms_version}</p>
            </div>
            {account.protectionEnds && <div className="space-y-1 text-sm">
              <p className="font-semibold">Fee protection ends
                <ContextHelp term="fee protection period">The agreed fee is protected for 30 elapsed days after mutual acceptance or renewal.</ContextHelp></p>
              <p>{date(account.protectionEnds)}</p>
              {account.windowEnds && <><p className="font-semibold">Renegotiation window
                <ContextHelp term="renegotiation window">A 10-day period after protection when NexTrade may propose a revised fee. An offer keeps its own response deadline.</ContextHelp></p>
                <p>{date(account.protectionEnds)} to {date(account.windowEnds)}</p></>}
            </div>}
          </div>}
        </section>
        {pending && <section className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h2 className="text-lg font-bold">{pending.party==='admin'?'NexTrade proposal':'Customer counteroffer'}</h2>
              <p className="text-sm text-slate-700">Submitted {date(pending.created_at)}</p></div>
            <Status label={pending.party==='admin'?'Awaiting billing contact':'Awaiting NexTrade Operations'}/>
          </div>
          <p className="text-2xl font-bold text-blue-950">{money(pending.fee_paise)} <span className="text-sm font-normal">per auction</span></p>
          {account.agreement && <p className="text-sm">Change from current fee {money(pending.fee_paise-account.agreement.fee_paise)}</p>}
          {pending.previous_fee_paise!=null && <p className="text-sm">Previous offer {money(pending.previous_fee_paise)}</p>}
          {pending.reason && <div className="break-words text-sm"><p className="font-semibold">Proposal explanation</p><p>{pending.reason}</p></div>}
          <p className="text-sm">Response deadline <strong>{date(pending.deadline)}</strong>
            <ContextHelp term="response deadline">An offer can be accepted or countered until this deadline, even if the revision window closes earlier.</ContextHelp></p>
          {!account.agreement && pending.party==='admin' && <p className="text-sm">The agreed fee is protected for 30 days from mutual acceptance. Acceptance sets the service rate. Payment for an auction is separate.</p>}
        </section>}
        {(opposing || mayPropose || mayResolve) && <section className={panel+' space-y-3'}>
          <h2 className="font-bold">{mayPropose?(account.agreement?'Propose a revised fee':'Create initial proposal'):mayResolve?'Resolve negotiation':'Respond to offer'}</h2>
          {(mayPropose||opposing) && <div className="grid gap-3 sm:grid-cols-2">
            <div><div className="flex items-center"><label htmlFor="fee-proposed-amount" className="text-sm font-semibold">Proposed fee in INR</label>
              {opposing && <ContextHelp term="counteroffer">Enter a different fee to send back for review. The other party must accept it before it becomes the agreed fee.</ContextHelp>}</div>
              <BillingAmountInput id="fee-proposed-amount" className={field} value={amount} onValueChange={setAmount}/>
            </div>
            {admin && <label className="text-sm font-semibold">Response days<input className={field} value={days} inputMode="numeric" onChange={e=>setDays(e.target.value)}/></label>}
            {admin && mayPropose && account.defaultFee && <button type="button" className={button} onClick={()=>setAmount(rupees(account.defaultFee!))}>Use configured proposal amount</button>}
          </div>}
          <label className="block text-sm font-semibold">Reason or explanation<textarea className={field} value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>
          {!admin && opposing && <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
            <button type="button" className={button} onClick={()=>setReading(true)}>Read Terms &amp; Conditions</button>
            <label className="flex items-start gap-2"><input type="checkbox" checked={accepted} onChange={e=>setAcknowledged(e.target.checked?ackKey:'')}/>
              I agree to these terms on behalf of my company for the fee I accept or counteroffer.</label>
          </div>}
          <div className="flex flex-wrap gap-2">
            {mayPropose && <button type="button" className={primary} onClick={()=>prepare('propose')}>{actions.propose}</button>}
            {opposing && (['accept','counter','reject'] as const).map(action=><button type="button" key={action}
              className={action==='accept'?primary:button} disabled={!admin && action!=='reject' && !accepted} onClick={()=>prepare(action)}>
              {action==='accept'&&!admin?'Review and accept':actions[action]}</button>)}
            {mayResolve && <button type="button" className={primary} onClick={()=>prepare('renew')}>{actions.renew}</button>}
            {mayResolve && account.phase!=='suspended' && <button type="button" className={button} onClick={()=>prepare('suspend')}>{actions.suspend}</button>}
          </div>
        </section>}
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">{notice}</p>}
        {!account.agreement && <Onboarding account={account} admin={admin}/>}
        <details className={panel+' space-y-2'}>
          <summary className="cursor-pointer text-sm font-semibold">
            View contacts · {account.activeContacts.length} authorized billing {account.activeContacts.length===1?'contact':'contacts'}
          </summary>
          <p className="text-sm">Commercial authority
            <ContextHelp term="authorized billing contact">An active employee whose company has confirmed their authority to respond to company-wide service fee offers.</ContextHelp>
          </p>
          {!admin && <p className="text-sm">{account.isContact?'You are an authorized billing contact.':'Your account has read-only commercial access.'}</p>}
          {!account.contactReady ? <p className="text-sm text-slate-600">No active billing contact is designated yet.</p> :
            <ul aria-label="Effective billing contacts" className="max-h-72 divide-y overflow-auto">
              {account.activeContacts.map(contact=><li key={contact.email} className="break-words py-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-1"><strong>{contact.name}</strong><Status label={contact.self?'Authorized · You':'Authorized'}/></div>
                <p className="text-slate-600">{contact.email}</p>
              </li>)}
            </ul>}
          {admin && account.contactReady && <Link className={button}
            to={'/admin/settings/companies?contacts='+encodeURIComponent(account.company.id)}>Manage Billing Contacts</Link>}
          {!admin && !account.agreement && <div className="border-t pt-2 text-sm">
            <p className="font-semibold">Contact NexTrade Operations</p>
            {account.supportEmail && <a className="block break-all text-blue-800 underline" href={'mailto:'+account.supportEmail}>{account.supportEmail}</a>}
            {account.supportPhone && <a className="block text-blue-800 underline" href={'tel:'+account.supportPhone}>{account.supportPhone}</a>}
            {!account.supportEmail&&!account.supportPhone && <p className="text-slate-600">Contact the NexTrade representative who arranged your account.</p>}
          </div>}
        </details>
        {(admin || !opposing) && <section className={panel+' flex flex-wrap items-center justify-between gap-2'}>
          <p className="text-sm font-semibold">Terms &amp; Conditions <span className="font-normal text-slate-600">· {account.termsVersion}</span></p>
          <button type="button" className={button} onClick={()=>setReading(true)}>Read Terms &amp; Conditions</button>
        </section>}
    </div>
    {account.offers && <FeeHistory account={account} page={page} searching={historyReady!==historyRequest} onPage={setPage} onSearch={searchHistory} termsPath={admin?'/api/admin/billing/fees/'+encodeURIComponent(account.company.id):'/api/customer/billing'}/>}
    {reading && <TermsReader version={account.termsVersion} content={account.terms} onClose={()=>setReading(false)}/>}
    <ConfirmModal isOpen={!!confirm} title={confirm ? actions[confirm.command.action] : ''} confirmText={confirm ? actions[confirm.command.action] : ''}
      message={confirm?.message ?? ''}
      isLoading={busy} onConfirm={()=>void submit()} onCancel={()=>setConfirm(null)} />
  </section>;
}
