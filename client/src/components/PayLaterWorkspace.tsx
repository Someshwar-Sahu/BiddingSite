import {useEffect,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {SearchInput,searchField,searchLabel} from './SearchInput';
import {billingButton} from './BillingPresentation';
import {SearchableSelect} from './SearchableSelect';
import {IstScheduleInput} from './IstScheduleInput';
import {ContextHelp} from './ContextHelp';
import {ConfirmModal} from './ConfirmModal';
import {tenderStartIso,tenderTimeLabel} from '../types/tender-schedule';

type Credit={id:string;obligation_id:string;organization_id:string;quote_revision:number;company:string;reference:string;
  procurement:string|null;auction_id:string|null;reason:string;decision_reason:string|null;deadline:number;status:string|null;fee_paise:number;
  requested_at:number;decided_at:number|null;currentCapacity:{used:number;limit:number}};
type Eligibility='disabled'|'enabled'|'exhausted'|'overdue'|'grace'|'suspended';
type Summary={policy:{capacity:number;days:number|null;grace_minutes:number};used:number;available:number;overdue:string[];grace:boolean;
  state?:Eligibility;open:(Credit&{outstanding:number;state:string})[]};
type View={quote:{id:string;reference:string;company:string;organization_id:string;procurement:string|null;fee_paise:number;auction_id:string|null;revision:number};
  company:Summary;credit:Credit|null;token:{issue_id:string;ordinal:number}|null;launch:{mechanism:string;started_at:number}|null;
  ready:string|null;reason:string|null;plan:{due_at:number|null};canManage:boolean;canRequest:boolean;canReserve:boolean;canPay:boolean;
  balance:{due:number;outstanding:number};issues:{id:string;reference:string;available:number}[];suspended:boolean;requestBlocker:string|null};
type Company={id:string;name:string;email:string;used:number;available:number;capacity:number;overdue:number;pending:number;state:Eligibility};
type Eligible={id:string;reference:string;procurement:string|null;deadline:number};
const eligibility:Record<Eligibility,string>={disabled:'Not enabled',enabled:'Enabled',exhausted:'Capacity exhausted',
  overdue:'Overdue restriction',grace:'Payment under verification',suspended:'New credit suspended'};
const box='space-y-3 rounded-lg border bg-white p-4';
const button='inline-block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
const money=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(value/100);
const stamp=(value:number)=>tenderTimeLabel(new Date(value).toISOString());
const label=(value:string|null)=>value===null?'Awaiting Admin review':value[0].toUpperCase()+value.slice(1);
const mechanism:Record<string,string>={cash:'Verified payment',credit:'Approved pay-later',token:'Auction token'};

async function json<T>(url:string,signal?:AbortSignal,post?:Record<string,unknown>):Promise<T> {
  const response=await fetch(url,post?{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(post)}:{signal,cache:'no-store'});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error??'Unable to load the financial arrangement.');
  return data;
}

function useRecord<T>(url:string,revision:number) {
  const [data,setData]=useState<T>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setError('');
    setData(undefined);
    if (!url) return;
    json<T>(url,controller.signal).then(result=>{if (!controller.signal.aborted) setData(result);})
      .catch(error=>{if (!controller.signal.aborted) setError(error.message);});
    return ()=>controller.abort();
  },[url,revision]);
  return {data,error};
}

function Capacity({summary}:{summary:Summary}) {
  return <div className="text-sm">
    {summary.policy.capacity>0?<p>{summary.used} of {summary.policy.capacity} slots used · {summary.available} available</p>:
      <p>Pay-later is not enabled for this company.</p>}
    <p>{summary.policy.days?summary.policy.days+' days from quotation acceptance':'Pay-later days are unconfigured'} · {summary.policy.grace_minutes} minute verification grace</p>
    {summary.grace&&<p className="text-amber-800">A payment is under verification after its deadline. New credit is paused.</p>}
    {summary.overdue.length>0&&<p className="text-red-800">{summary.overdue.length} overdue {summary.overdue.length===1?'obligation':'obligations'}. Settle overdue balances to restore eligible transactions.</p>}
  </div>;
}

export function ArrangementPanel({id,revision,admin=false,compact=false}:{id:string;revision:number;admin?:boolean;compact?:boolean}) {
  const root=(admin?'/admin':'/customer')+'/billing';
  const endpoint='/api'+root+'/pay-later/quotation/'+encodeURIComponent(id)+'/'+revision;
  const [reload,setReload]=useState(0);
  const {data,error}=useRecord<View>(endpoint,reload);
  const [action,setAction]=useState<'request'|'token'|'approved'|'rejected'|'withdrawn'|'extend'|null>(null);
  const [reason,setReason]=useState('');
  const [issue,setIssue]=useState('');
  const [deadline,setDeadline]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [failure,setFailure]=useState('');
  const [operation,setOperation]=useState('');
  const [confirm,setConfirm]=useState(false);
  if (error) return <p role="alert">Financial authorization could not be loaded. <button className={button} onClick={()=>setReload(n=>n+1)}>Retry</button></p>;
  if (!data) return <p role="status">Loading financial authorization…</p>;
  const view=data;
  const credit=data.credit;
  const start=(next:NonNullable<typeof action>)=>{
    setAction(next);setReason('');setIssue('');setDeadline('');setFailure('');setMessage('');setOperation(crypto.randomUUID());
  };
  const submit=async()=>{
    if (!action||busy) return;
    setBusy(true);setFailure('');
    try {
      if (action==='request'||action==='token') {
        await json(endpoint+'/'+action,undefined,{operationId:operation,reason,dueAt:view.plan.due_at,issueId:issue});
      } else if (credit) {
        await json('/api'+root+'/pay-later/request/'+encodeURIComponent(credit.id)+'/decision',undefined,
          {operationId:operation,action,reason,deadline:tenderStartIso(deadline),previousDeadline:credit.deadline});
      }
      setAction(null);setMessage('Financial arrangement updated.');setReload(n=>n+1);
    } catch(error) {setFailure(error instanceof Error?error.message:'Unable to save the arrangement.');}
    finally {setBusy(false);setConfirm(false);}
  };
  const chosen=data.launch?.mechanism??data.ready;
  const paymentUrl=admin?`${root}/payments/company/${encodeURIComponent(data.quote.organization_id)}/quote/${encodeURIComponent(id)}/${revision}`
    :`${root}/payments?quote=${encodeURIComponent(id)}&revision=${revision}`;
  return <section aria-label="Financial authorization" className={box}>
    <h3 className="font-semibold">Financial authorization <ContextHelp term="financial authorization">Operational approval and the financial arrangement are separate. Starting requires both.</ContextHelp></h3>
    <p>{data.quote.reference} · {money(data.quote.fee_paise)} · {chosen?mechanism[chosen]:'Authorization pending'}</p>
    {data.reason&&!data.launch&&<p className="text-amber-800">{data.reason}</p>}
    <p>{data.token?'Covered by an auction token':data.balance.outstanding?money(data.balance.outstanding)+' outstanding':'Payment settled'}
      {credit?' · Pay-later '+label(credit.status):''}</p>
    {credit&&<><p>Deadline {stamp(credit.deadline)}</p>
      {!compact&&<><p>Request from {data.quote.company}{data.quote.procurement?' · '+data.quote.procurement:''} · Version {revision}</p>
        <p>Request reason: {credit.reason}</p>{credit.decision_reason&&<p>Decision reason: {credit.decision_reason}</p>}</>}</>}
    {data.token&&<p>Token {data.token.ordinal} · {data.launch?'Consumed':'Reserved'}</p>}
    <div className="flex flex-wrap gap-2">
      {(admin||data.canPay)&&!data.token&&<Link className={button} to={paymentUrl}>
        {!admin&&data.canManage?'Pay now or view payment':'Open payment record'}</Link>}
      <Link className={button} to={root+'/pay-later'+(admin&&credit?'/company/'+encodeURIComponent(credit.organization_id):'')}>Pay-later workspace</Link>
      {data.token&&<Link className={button} to={root+'/tokens?token='+encodeURIComponent(data.token.issue_id)+'&ordinal='+data.token.ordinal}>View reserved token</Link>}
      {compact&&<Link className={button} to={root+'/quotations?quote='+encodeURIComponent(id)}>Manage arrangement</Link>}
    </div>
    {!compact&&<><Capacity summary={data.company}/>
      {data.suspended&&<p className="text-amber-800">Fee negotiation has suspended new pay-later commitments.</p>}
      {!admin&&data.canManage&&<div className="flex flex-wrap gap-2">
        {data.canRequest&&<button className={button} onClick={()=>start('request')}>Request pay-later</button>}
        {data.canReserve&&data.issues.length>0&&<button className={button} onClick={()=>start('token')}>Use an auction token</button>}
        {credit?.status===null&&<button className={button} onClick={()=>start('withdrawn')}>Withdraw request</button>}
      </div>}
      {!admin&&data.canManage&&data.requestBlocker&&<p className="text-sm text-slate-700">{data.requestBlocker}</p>}
      {!admin&&data.canManage&&data.canReserve&&!data.issues.length&&<p className="text-sm">No eligible auction tokens are available.</p>}
      {admin&&credit?.status===null&&<div className="flex gap-2">
        <button className={button} onClick={()=>start('approved')}>Approve pay-later</button>
        <button className={button} onClick={()=>start('rejected')}>Reject request</button>
      </div>}
      {admin&&credit?.status==='approved'&&data.balance.outstanding>0&&<button className={button} onClick={()=>start('extend')}>Extend payment deadline</button>}
      {!admin&&!data.canManage&&<p className="text-sm">Your company’s assigned employee or an authorized billing contact can manage this arrangement.</p>}
      {message&&<p role="status">{message}</p>}
      {action&&<form onSubmit={(event:FormEvent)=>{event.preventDefault();setConfirm(true);}} className="space-y-3 rounded-lg border p-3">
        <p className="font-semibold">{action==='token'?'Reserve one company token':action==='request'?'Request pay-later':action==='extend'?'Extend deadline':label(action)}
          {' · '}{data.quote.reference}{' · '}{money(data.quote.fee_paise)}</p>
        {action==='request'&&data.plan.due_at&&<p>Requested deadline {stamp(data.plan.due_at)}. Admin approval is required before this arrangement can authorize the auction.</p>}
        {action==='token'?<><p>This reserves one available token for this quotation. The token is consumed when the auction starts.</p>
          <SearchableSelect label="Available token or Auction Pass" placeholder="Search originating quotation references" value={issue} onChange={setIssue}
            options={data.issues.map(row=>({id:row.id,primary:row.reference,secondary:row.available+' available'}))}/></>:
          <label className="block">Reason<textarea className="block w-full rounded border p-2" required maxLength={500}
            value={reason} onChange={event=>setReason(event.target.value)}/></label>}
        {action==='extend'&&<IstScheduleInput label="New payment deadline" value={deadline} onChange={setDeadline}/>}
        {failure&&<p role="alert" className="text-red-800">{failure}</p>}
        <button type="submit" className={button} disabled={busy||(action==='token'?!issue:!reason.trim())||(action==='extend'&&!deadline)}>
          {busy?'Saving…':'Review action'}
        </button>{' '}
        <button type="button" className={button} disabled={busy} onClick={()=>setAction(null)}>Cancel</button>
      </form>}
      <ConfirmModal isOpen={confirm} title="Confirm financial arrangement" isLoading={busy}
        message={`${data.quote.company} · ${data.quote.reference} · ${money(data.quote.fee_paise)}. `+
          (action==='token'?'Reserve one token for this service.':action==='request'&&data.plan.due_at?
            'Request pay-later through '+stamp(data.plan.due_at)+'. Admin approval is required.':
            action==='extend'?'Record the revised payment deadline.':action==='approved'?'Reserve one company pay-later slot.':'Record this decision on the request.')}
        onConfirm={()=>void submit()} onCancel={()=>setConfirm(false)}/>
    </>}
  </section>;
}

type WorkspaceData={rows:(Company|Credit)[];more:boolean;summary?:Summary;
  identity?:Pick<Company,'id'|'name'|'email'>;overduePayments?:{id:string;revision:number;reference:string}[]};

function Table({label:caption,headers,children}:{label:string;headers:string[];children:ReactNode}) {
  return <div className="min-w-0 max-w-full overflow-x-auto rounded-lg border" role="region" aria-label={caption} tabIndex={0}>
    <table className="w-full text-left text-sm">
      <thead className="bg-slate-100"><tr>{headers.map(header=><th className="px-3 py-2" scope="col" key={header}>{header}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-200 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top">{children}</tbody>
    </table>
  </div>;
}

function Status({state}:{state:Eligibility}) {
  return <span className={'inline-block rounded-full px-2 py-1 text-xs font-semibold '+
    (state==='enabled'?'bg-emerald-50 text-emerald-800':state==='disabled'?'bg-slate-100 text-slate-700':'bg-amber-50 text-amber-900')}>
    {eligibility[state]}
  </span>;
}

function PayLaterSummary({summary,admin,root}:{summary:Summary;admin:boolean;root:string}) {
  const {policy,state='disabled'}=summary;
  const disabled=state==='disabled';
  const lead=disabled?'Pay-later is not enabled for this company.':state==='exhausted'?
    'Settle an outstanding approved obligation before requesting another slot.':state==='overdue'?
    'Settle overdue payments to restore eligibility.':state==='grace'?
    'A payment is under verification after its deadline. New credit is paused.':state==='suspended'?
    'NexTrade Operations has paused new pay-later commitments.':null;
  const details=[['Slots used',String(summary.used)],['Company limit',String(policy.capacity)],['Available slots',String(summary.available)]];
  const grace=policy.grace_minutes===1440?'24 hours':policy.grace_minutes===60?'1 hour':
    policy.grace_minutes===1?'1 minute':policy.grace_minutes+' minutes';

  return <section aria-labelledby="pay-later-overview" className="rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 id="pay-later-overview" className="font-semibold">{admin?'Credit overview':'Your pay-later status'}</h3>
      <Status state={state}/>
    </div>
    {lead&&<p className="mt-3 text-sm text-slate-700">{lead}</p>}
    {(!disabled||summary.used>0)&&<dl className="mt-4 grid grid-cols-3 divide-x divide-slate-200 rounded-lg bg-slate-50 py-3">
      {details.map(([name,value])=><div className="min-w-0 px-2 sm:px-4" key={name}>
        <dt className="text-xs leading-5 text-slate-600">{name}</dt><dd className="text-xl font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>}
    {(!disabled||admin)&&<dl className="mt-4 grid gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-2">
      <div><dt className="text-slate-600">Payment deadline</dt><dd className="font-medium">{policy.days?
        policy.days+' days from quotation acceptance':'Unconfigured'}</dd></div>
      <div><dt className="text-slate-600">Verification grace</dt><dd className="font-medium">{grace}</dd></div>
    </dl>}
    {!admin&&<div className="mt-4 border-t border-slate-200 pt-4">
      {disabled&&<p className="mb-3 text-sm text-slate-600">Contact NexTrade Operations about enabling pay-later. You can still review bank transfer and eligible token options.</p>}
      <div className="flex flex-wrap gap-2">
        {state==='enabled'&&<Link className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          to={root+'/pay-later?view=eligible'}>View eligible quotations</Link>}
        <Link className={button} to={root+'/payments'}>Go to payments</Link>
        <Link className={button} to={root+'/tokens'}>View auction tokens</Link>
      </div>
    </div>}
  </section>;
}

export function PayLaterWorkspace({admin=false,queue=false}:{admin?:boolean;queue?:boolean}) {
  const {companyId}=useParams();
  const [params,setParams]=useSearchParams();
  const q=params.get('q')??'';
  const rawPage=Number(params.get('page'));
  const page=Number.isSafeInteger(rawPage)&&rawPage>=0&&rawPage<=10000?rawPage:0;
  const root=(admin?'/admin':'/customer')+'/billing';
  const endpoint='/api'+root+'/pay-later';
  const directory=admin&&!companyId&&!queue;
  const listing=!admin&&params.get('view')==='eligible';
  const filter=params.get(directory?'state':'status')??'';
  const query=new URLSearchParams({q,page:String(page),...(companyId?{company:companyId}:{}),
    ...(directory?{state:filter}:{status:queue?'pending':filter})});
  const [reload,setReload]=useState(0);
  const {data,error}=useRecord<WorkspaceData>(endpoint+(directory?'/companies':'')+'?'+query,reload);
  const eligible=useRecord<{rows:Eligible[];more:boolean}>(listing?endpoint+'/eligible?page='+page:'',reload);
  const rootPath=root+'/pay-later';
  const quotation=(id:string)=>root+'/quotations?quote='+encodeURIComponent(id);
  const payment=(row:{id:string;revision:number;organization?:string})=>admin?
    root+'/payments/company/'+encodeURIComponent(row.organization??companyId??'')+'/quote/'+encodeURIComponent(row.id)+'/'+row.revision:
    root+'/payments?quote='+encodeURIComponent(row.id)+'&revision='+row.revision;
  const update=(key:string,value:string)=>{
    const next=new URLSearchParams(params);
    if (key!=='page') next.delete('page');
    if (value) next.set(key,value);else next.delete(key);
    setParams(next,{replace:key==='q'});
  };
  const summary=data?.summary;
  const companyRows=data?.rows.filter((row):row is Company=>'name' in row)??[];
  const creditRows=data?.rows.filter((row):row is Credit=>'reference' in row)??[];
  const more=listing?eligible.data?.more:data?.more;
  const showFilters=directory||queue||Boolean(q||filter||page||creditRows.length);
  return <div className={'min-w-0 space-y-5 text-slate-900 '+(!admin?'mx-auto max-w-4xl':'')}>
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3 px-1">
      <div className="min-w-0">
        <h2 className="break-words text-2xl font-bold tracking-tight">{queue?'Pending pay-later requests':listing?'Eligible service quotations':
        companyId?(data?.identity?.name??'Company pay-later'):'Pay-later'}</h2>
        {admin&&data?.identity&&<p className="mt-1 break-words text-sm text-slate-600">{data.identity.id} · {data.identity.email}</p>}
      </div>
      {admin&&<nav className="flex min-w-0 max-w-full flex-wrap items-center gap-2" aria-label="Pay-later navigation">
        {!directory&&<Link className={billingButton} to={rootPath}>Company directory</Link>}
        <Link className={billingButton} to={rootPath+'/pending'}>Pending requests</Link>
        {companyId&&<Link className={billingButton} to={'/admin/settings/companies?company='+encodeURIComponent(companyId)}>Company billing settings</Link>}
      </nav>}
      {listing&&<Link className={button} to={rootPath}>Back to pay-later</Link>}
    </header>
    {summary&&!listing&&<PayLaterSummary summary={summary} admin={admin} root={root}/>}
    {summary&&!listing&&(summary.open.length>0||Boolean(data?.overduePayments?.length))&&<div className={box}><details open>
          <summary className="cursor-pointer font-semibold">Outstanding obligations</summary>
          <ul className="divide-y">{summary.open.map(row=><li key={row.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <Link className="underline" to={quotation(row.obligation_id)}>{row.reference}</Link>
            <span>{money(row.outstanding)} · {stamp(row.deadline)} · {row.state==='grace'?'Verification grace':label(row.state)}</span>
            <Link className={button} to={payment({id:row.obligation_id,revision:row.quote_revision,organization:row.organization_id})}>Open payment</Link>
          </li>)}
          {data?.overduePayments?.filter(row=>!summary.open.some(open=>open.obligation_id===row.id)).map(row=>
            <li key={row.id} className="py-2 text-sm"><Link className="underline" to={payment(row)}>Settle overdue payment · {row.reference}</Link></li>)}</ul>
    </details></div>}
    {listing?<section className={box}>
      {eligible.error?<p role="alert">{eligible.error}</p>:!eligible.data?<p role="status">Loading eligible quotations…</p>:
        !eligible.data.rows.length?<p>No accepted service quotations are currently eligible for you to request pay-later.</p>:
        <Table label="Eligible service quotations" headers={['Quotation','Procurement','Payment deadline','Action']}>
          {eligible.data.rows.map(row=><tr key={row.id}><td>{row.reference}</td><td>{row.procurement??'Tender'}</td>
            <td>{stamp(row.deadline)}</td><td><Link className={button} to={quotation(row.id)}>Open eligible quotation</Link></td></tr>)}
        </Table>}
    </section>:<section className={box+' min-w-0'}>
      <h3 className="font-semibold">{directory?'Companies':queue?'Requests awaiting review':'Request history'}</h3>
      {showFilters&&<div className="grid max-w-3xl items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SearchInput showLabel label={directory?'Search companies':'Search requests'} value={q} onChange={value=>update('q',value)}/>
        {!queue&&<label className="min-w-0"><span className={searchLabel}>{directory?'Eligibility':'Request status'}</span>
          <select className={searchField+' block px-2'}
            value={filter} onChange={event=>update(directory?'state':'status',event.target.value)}>
            <option value="">All {directory?'companies':'requests'}</option>
            {(directory?Object.entries(eligibility):[['pending','Awaiting Admin review'],['approved','Approved'],
              ['rejected','Rejected'],['withdrawn','Withdrawn']]).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select></label>}
      </div>}
      {error?<p role="alert">{error} <button className={button} onClick={()=>setReload(n=>n+1)}>Retry</button></p>:
        !data?<p role="status">Loading pay-later records…</p>:directory?
          companyRows.length?<Table label="Pay-later company directory" headers={['Company','Eligibility','Used / Limit','Available','Overdue','Pending requests','Action']}>
            {companyRows.map(row=><tr key={row.id}><td className="min-w-36 break-words">
              <Link className="font-semibold underline" to={rootPath+'/company/'+encodeURIComponent(row.id)}>{row.name}</Link>
              <p className="text-xs text-slate-600">{row.id}<br/>{row.email}</p></td><td><Status state={row.state}/></td>
              <td>{row.used} / {row.capacity}</td><td>{row.available}</td><td>{row.overdue}</td><td>{row.pending}</td>
              <td><Link className={button} to={rootPath+'/company/'+encodeURIComponent(row.id)}>Open company</Link></td></tr>)}
          </Table>:<p>{q||filter?'No companies match these filters.':'No companies have been registered.'}</p>:
          creditRows.length?<Table label={queue?'Pending pay-later requests':'Pay-later request history'}
            headers={[...(queue?['Company']:[]),'Quotation and procurement','Service fee','Requested','Deadline','Status','Action']}>
            {creditRows.map(row=><tr key={row.id}>
              {queue&&<td><Link className="underline" to={rootPath+'/company/'+encodeURIComponent(row.organization_id)}>{row.company}</Link>
                <p className="text-xs">{row.organization_id} · {row.currentCapacity.used} / {row.currentCapacity.limit} used</p></td>}
              <td><Link className="font-semibold underline" to={quotation(row.obligation_id)}>{row.reference}</Link>
                {row.auction_id?<p><Link className="underline" to={admin?'/admin/auction-editor?id='+encodeURIComponent(row.auction_id):
                  '/customer/auctions/'+encodeURIComponent(row.auction_id)}>{row.auction_id}</Link></p>:<p>{row.procurement??'Tender awaiting conversion'}</p>}</td>
              <td>{money(row.fee_paise)}</td><td>{stamp(row.requested_at)}</td><td>{stamp(row.deadline)}</td>
              <td><strong>{label(row.status)}</strong>{row.decided_at&&<p>{stamp(row.decided_at)}</p>}
                {row.decision_reason&&<p className="max-w-56 break-words">{row.decision_reason}</p>}</td>
              <td><Link className={button} to={quotation(row.obligation_id)}>Review arrangement</Link>
                {row.status==='approved'&&<p><Link className="underline" to={payment({id:row.obligation_id,revision:row.quote_revision,organization:row.organization_id})}>Payments</Link></p>}</td>
            </tr>)}
          </Table>:<p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
            {q||filter?'No requests match these filters.':queue?'No requests are awaiting review.':'No pay-later requests have been submitted.'}</p>}
    </section>}
    {(page>0||more)&&<nav className="flex items-center gap-2" aria-label="Pay-later pages">
      <button className={button} disabled={page===0} onClick={()=>update('page',String(page-1))}>Previous</button>
      <span className="text-sm">Page {page+1}</span>
      <button className={button} disabled={!more} onClick={()=>update('page',String(page+1))}>Next</button>
    </nav>}
  </div>;
}
