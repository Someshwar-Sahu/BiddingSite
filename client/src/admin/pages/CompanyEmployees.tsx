import { useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmModal } from '../../components/ConfirmModal';
import { ActivationResult, CompanyIdentity, EmployeeForm, errorMessage, field, panel, post, primary, read, secondary, type Company, type Result } from './CompanyPeople';

type Employee={id:string;full_name:string;email:string;phone?:string;status:string;created_at?:string;verified_at?:string;
  outstanding_count:number;can_rotate_activation:number;can_deactivate:boolean;can_reactivate:boolean};
type Work={id:string;title:string;status:string;kind:string};
type Overview={company:Company;employees:Employee[];total:number;unassigned_work:Work[];eligible_company_buyers:number};
type Activity={id:string;actor_name?:string|null;action:string;reason:string;created_at:string};
type Detail={work:Work[];normal_deactivation_block:string|null;history:Activity[];history_total:number};
type ActivityPage={entries:Activity[];total:number;page:number;pageSize:number};
type Action='deactivate'|'emergency_deactivate'|'reactivate'|'regenerate';
const labels:Record<string,string>={active:'Active',pending_activation:'Pending activation',pending_registration:'Pending email verification',
  deactivated:'Deactivated',deactivate:'Deactivate',emergency_deactivate:'Emergency Deactivate',reactivate:'Reactivate',regenerate:'Generate New Activation Link'};
const rowColumns='lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.7fr)_9rem]';
const dateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'Asia/Kolkata'});
const activityDateFormat=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const activityLabels:Record<string,string>={rotate_activation:'Activation link regenerated',deactivate:'Account deactivated',
  emergency_deactivate:'Emergency deactivation',reactivate:'Account reactivated'};
function dateLabel(value?:string,format=dateFormat) {
  const date=value?new Date(value.includes('T')?value:value.replace(' ','T')+'Z'):null;
  return date && Number.isFinite(date.getTime())?format.format(date):'—';
}

function WorkList({work}:{work:Work[]}) {
  return <ul tabIndex={0} aria-label="Procurement work" className="mt-2 max-h-60 divide-y divide-slate-200 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white px-3 focus-visible:outline-blue-600">{work.map(item=><li key={`${item.kind}:${item.id}`} className="flex flex-wrap items-start justify-between gap-2 py-2 text-slate-700">
    <div className="min-w-0 break-words [overflow-wrap:anywhere]"><strong className="text-slate-900">{item.title}</strong><p className="text-xs text-slate-600">{item.kind} · {item.id}</p></div>
    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold capitalize ring-1 ring-slate-200">{item.status.replace(/_/g,' ')}</span>
  </li>)}</ul>;
}

function ActivityList({entries}:{entries:Activity[]}) {
  return <ol className="divide-y divide-slate-200" aria-label="Account activity entries">
    {entries.map(entry=><li key={entry.id} className="py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <strong className="text-slate-900">{activityLabels[entry.action]??'Account activity'}</strong>
        <time className="text-xs text-slate-600">{dateLabel(entry.created_at,activityDateFormat)} IST</time>
      </div>
      <p className="break-words text-xs font-medium text-slate-600">{entry.actor_name || 'Actor unavailable'}</p>
      {entry.reason && <p className="mt-1 break-words text-sm text-slate-700">{entry.reason}</p>}
    </li>)}
  </ol>;
}

function ActivityDialog({endpoint,employee,onClose}:{endpoint:string;employee:Employee;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const titleId=useId();
  const [page,setPage]=useState(1);
  const [result,setResult]=useState<ActivityPage|null>(null);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>{element?.close();};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    setResult(null);setError('');
    read<ActivityPage>(`${endpoint}/activity?page=${page}`,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setResult(data);})
      .catch(error=>{if(!controller.signal.aborted)setError(errorMessage(error));});
    return ()=>controller.abort();
  },[endpoint,page,attempt]);
  const lastPage=result?Math.max(1,Math.ceil(result.total/result.pageSize)):page;
  function dismiss() {
    dialog.current?.close();
    onClose();
  }
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();dismiss();}}
    className="m-auto max-h-[min(84dvh,42rem)] w-[calc(100%_-_2rem)] max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-sm text-slate-800 shadow-2xl backdrop:bg-slate-950/60">
    <div className="flex max-h-[min(84dvh,42rem)] flex-col">
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h3 id={titleId} className="text-lg font-bold text-slate-900">Full account activity</h3>
          <p className="break-words text-sm text-slate-600">{employee.full_name}{result? ` · ${result.total} activities`:''}</p>
        </div>
        <button type="button" className={secondary} onClick={dismiss}>Close</button>
      </header>
      <div key={page} tabIndex={0} aria-label="Activity history page" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 focus-visible:outline-blue-600 sm:px-5">
        {error?<div role="alert" className="space-y-2 py-3 text-red-800"><p>{error}</p><button type="button" className={secondary} onClick={()=>setAttempt(value=>value+1)}>Retry</button></div>:
          !result?<p role="status" className="py-3 text-slate-600">Loading account activity…</p>:
            result.entries.length?<ActivityList entries={result.entries}/>:<p className="py-3 text-slate-600">No account activity on this page.</p>}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 sm:px-5">
        <button type="button" className={secondary} disabled={page<=1 || (!result && !error)} onClick={()=>setPage(page-1)}>Previous</button>
        <span className="text-xs font-semibold text-slate-700" aria-live="polite">{result?`Page ${page} of ${lastPage}`:`Page ${page}`}</span>
        <button type="button" className={secondary} disabled={!result || page>=lastPage} onClick={()=>setPage(page+1)}>Next</button>
      </footer>
    </div>
  </dialog>;
}

function AccountStatus({employee,showLabel=false}:{employee:Employee;showLabel?:boolean}) {
  return <div className="space-y-1">
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${employee.status==='active'?'bg-emerald-50 text-emerald-900':employee.status==='deactivated'?'bg-slate-100 text-slate-700':'bg-amber-50 text-amber-900'}`}>{showLabel && 'Account · '}{labels[employee.status]??employee.status}</span>
    {employee.verified_at && <p className="text-xs text-slate-600">{showLabel?'Work email verified':'Email verified'} {dateLabel(employee.verified_at)}</p>}
  </div>;
}

function EmployeeDetails({base,employee,onChanged}: {base:string;employee:Employee;onChanged:()=>void}) {
  const [detail,setDetail]=useState<Detail|null>(null);
  const [error,setError]=useState('');
  const [result,setResult]=useState<Result|null>(null);
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  const [action,setAction]=useState<Action|null>(null);
  const [reason,setReason]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [revision,setRevision]=useState(0);
  const [showActivity,setShowActivity]=useState(false);
  const endpoint=`${base}/${encodeURIComponent(employee.id)}`;
  useEffect(()=>{
    const controller=new AbortController();
    read<Detail>(`${endpoint}/work`,{signal:controller.signal}).then(setDetail).catch(error=>{if (!controller.signal.aborted) setError(errorMessage(error));});
    return ()=>controller.abort();
  },[endpoint,revision]);
  async function save() {
    if (!action || busy) return;
    setBusy(true);setError('');setResult(null);setNotice('');
    try {
      if (action==='regenerate') setResult(await post<Result>(`${endpoint}/activation-link`,{send_email:false}));
      else {
        await post(`${endpoint}/access`,{action,reason,confirmed:true});
        setNotice(action==='reactivate'?'Account access restored. The employee must sign in again.':'Account access revoked. Procurement records were preserved.');
      }
      setAction(null);setReason('');setConfirm(false);setRevision(value=>value+1);onChanged();
    } catch(error) {setError(errorMessage(error));setConfirm(false);}
    finally {setBusy(false);}
  }
  function choose(next:Action) {setAction(next);setReason('');setError('');setResult(null);setNotice('');setConfirm(next==='regenerate');}
  return <div className="mt-3 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
    <section aria-label="Account information" className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
      <div className="min-w-0">
        <h3 className="font-bold text-slate-900">Account information</h3>
        <p className="mt-1 break-words font-semibold text-slate-800">{employee.full_name}</p>
        <p className="break-all text-xs text-slate-600">{employee.email}{employee.phone?` · ${employee.phone}`:''}</p>
        <p className="mt-1 text-xs text-slate-600">Added {dateLabel(employee.created_at)}</p>
      </div>
      <AccountStatus employee={employee} showLabel/>
    </section>
    <section aria-label="Individual procurement work" className="rounded-xl border border-slate-200 bg-white p-3">
      <h3 className="font-bold">Individual procurement work <span className="ml-1 text-xs font-medium text-slate-600">{detail?.work.length??employee.outstanding_count} open</span></h3>
      {detail?detail.work.length?<details className="mt-2">
        <summary className="cursor-pointer text-sm font-semibold text-blue-800">View individual work</summary>
        <WorkList work={detail.work}/>
      </details>:
        <p className="mt-1 text-slate-600">No outstanding work found.</p>:error?<button className={secondary} onClick={()=>{setError('');setRevision(value=>value+1);}}>Retry</button>:<p role="status">Checking outstanding work…</p>}
      {employee.can_deactivate && detail?.normal_deactivation_block && <p className="mt-2 text-sm font-semibold text-amber-900">{detail.normal_deactivation_block}</p>}
    </section>
    {detail && <section aria-label="Account activity" className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">Account Activity <span className="ml-1 text-xs font-medium text-slate-600">{detail.history_total} {detail.history_total===1?'activity':'activities'}</span></h3>
        {detail.history_total>3 && <button type="button" className={secondary} onClick={()=>setShowActivity(true)}>View Full History</button>}
      </div>
      {detail.history.length?<ActivityList entries={detail.history}/>:<p className="mt-2 text-sm text-slate-600">No account activity recorded.</p>}
    </section>}
    {showActivity && <ActivityDialog endpoint={endpoint} employee={employee} onClose={()=>setShowActivity(false)}/>}
    {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800" role="alert">{error}</p>}
    {notice && <p className="rounded-lg bg-emerald-50 p-3 text-emerald-900" role="status">{notice}</p>}
    {result && <ActivationResult result={result}/>}
    <h3 className="font-bold text-slate-900">Account actions</h3>
    <div className="flex flex-wrap gap-2">
      {employee.can_reactivate && <button className={primary} type="button" disabled={busy} onClick={()=>choose('reactivate')}>Reactivate</button>}
      {employee.can_deactivate && <>
        {Boolean(employee.can_rotate_activation) && <button className={secondary} type="button" disabled={busy} onClick={()=>choose('regenerate')}>{labels.regenerate}</button>}
        <button className={secondary} type="button" disabled={busy || !detail || !!detail.normal_deactivation_block} onClick={()=>choose('deactivate')}>Deactivate</button>
        <button className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-bold text-red-800 hover:bg-red-100" type="button" disabled={busy} onClick={()=>choose('emergency_deactivate')}>Emergency Deactivate</button>
      </>}
    </div>
    {employee.status==='deactivated' && !employee.can_reactivate && <p className="text-slate-600">This account has no eligible prior state to restore.</p>}
    {action && action!=='regenerate' && <form className="max-w-xl space-y-3" onSubmit={event=>{event.preventDefault();if (reason.trim()) setConfirm(true);}}>
      <label className="block font-semibold">Reason for {labels[action].toLowerCase()}<textarea className={field} maxLength={500} required value={reason} onChange={event=>setReason(event.target.value)}/></label>
      <div className="flex gap-2"><button className={primary} disabled={busy || !reason.trim()}>Review Access Change</button><button type="button" className={secondary} onClick={()=>setAction(null)}>Cancel</button></div>
    </form>}
    <ConfirmModal isOpen={confirm} title={action?labels[action]:''}
      message={`${employee.full_name} · ${employee.email}\n${action==='regenerate'?'Any previous activation link becomes invalid.':action==='reactivate'?'The employee must sign in or complete activation again.':'Current sessions will end. Procurement work and history will be retained.'}`}
      confirmText={action?labels[action]:'Confirm'} variant={action==='emergency_deactivate'?'danger':'primary'} isLoading={busy}
      onConfirm={()=>void save()} onCancel={()=>{setConfirm(false);if(action==='regenerate')setAction(null);}}/>
  </div>;
}

export function CompanyEmployees() {
  const {id=''}=useParams();
  return <Directory key={id} id={id}/>;
}

function Directory({id}:{id:string}) {
  const filterId=useId();
  const [overview,setOverview]=useState<Overview|null>(null);
  const [error,setError]=useState('');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState('all');
  const [selected,setSelected]=useState('');
  const [adding,setAdding]=useState(false);
  const [revision,setRevision]=useState(0);
  const base=`/api/admin/companies/${encodeURIComponent(id)}/employees`;
  const changed=()=>setRevision(value=>value+1);
  useEffect(()=>{
    const controller=new AbortController();setError('');
    read<Overview>(base,{signal:controller.signal}).then(setOverview).catch(error=>{if (!controller.signal.aborted) setError(errorMessage(error));});
    return ()=>controller.abort();
  },[base,revision]);
  const needle=query.trim().toLowerCase();
  const matching=overview?.employees.filter(employee=>(filter==='all'||employee.status===filter)&&[employee.full_name,employee.email].some(text=>text.toLowerCase().includes(needle)));
  return <div className="space-y-4 text-sm">
    <header className={`${panel} space-y-3`}>
      <Link to="/admin/clients" className="font-semibold text-blue-800 hover:underline">← Client Directory</Link>
      <div className="flex flex-wrap items-start justify-between gap-3"><div>
        <h1 className="text-xl font-bold text-slate-900">Company employees</h1>
        {overview && <div className="mt-2"><CompanyIdentity company={overview.company}/><p className="mt-1 text-slate-700">{overview.total} {overview.total===1?'employee':'employees'}</p></div>}
      </div>{overview && <button className={primary} aria-expanded={adding} type="button" onClick={()=>setAdding(value=>!value)}>{adding?'Close Employee Form':'Add Employee'}</button>}</div>
    </header>
    {error && <p role="alert" className={`${panel} text-red-800`}>{error} <button className={secondary} onClick={changed}>Retry</button></p>}
    {!overview && !error && <p className={panel} role="status">Loading company employees…</p>}
    {adding && overview && <EmployeeForm company={overview.company} onAdded={changed}/>}
    {overview && <div className={`${panel} grid gap-3 sm:grid-cols-2`}>
      <label>Search employees<input type="search" className={field} placeholder="Name or email" value={query} onChange={event=>setQuery(event.target.value)}/></label>
      <div><label htmlFor={filterId}>Account status</label><select id={filterId} className={field} value={filter} onChange={event=>setFilter(event.target.value)}><option value="all">All statuses</option>
        {['active','pending_activation','pending_registration','deactivated'].map(status=><option key={status} value={status}>{labels[status]}</option>)}</select></div>
    </div>}
    {matching?.length===0 && <p className={panel} role="status">{overview?.total?'No employees match your filters.':'This company has no employees yet.'}</p>}
    {!!matching?.length && <section aria-label="Employee directory" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div aria-hidden="true" data-employee-columns className={`hidden gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 lg:grid ${rowColumns}`}>
        <span>Employee</span><span>Phone</span><span>Account access</span><span>Added</span><span className="text-center">Open work</span><span className="text-right">Actions</span>
      </div>
      <div className="divide-y divide-slate-200">{matching.map(employee=><article key={employee.id} className="px-4 py-3">
        <div data-employee-columns className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 ${rowColumns}`}>
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <h2 className="break-words font-bold text-slate-900">{employee.full_name}</h2><p className="break-all text-xs text-slate-600">{employee.email}</p>
          </div>
          <div className="min-w-0 break-words text-xs text-slate-700"><span className="block font-semibold lg:sr-only">Phone</span>{employee.phone || '—'}</div>
          <AccountStatus employee={employee}/>
          <div className="text-xs text-slate-700"><span className="block font-semibold lg:sr-only">Added</span>{dateLabel(employee.created_at)}</div>
          <div className="text-xs tabular-nums text-slate-700 lg:text-center"><span className="block font-semibold lg:sr-only">Open work</span>{employee.outstanding_count}</div>
          <div className="col-span-2 lg:col-span-1 lg:text-right">
            <button className={`${secondary} whitespace-nowrap`} type="button" aria-expanded={selected===employee.id} onClick={()=>setSelected(selected===employee.id?'':employee.id)}>Manage Account</button>
          </div>
        </div>
        {selected===employee.id && <EmployeeDetails base={base} employee={employee} onChanged={changed}/>}
      </article>)}</div>
    </section>}
    {!!overview?.unassigned_work.length && <section aria-labelledby="unassigned-company-work" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <h2 id="unassigned-company-work" className="font-bold text-slate-900">Unassigned company work <span className="ml-1 text-xs font-semibold text-amber-900">{overview.unassigned_work.length} open</span></h2>
      <p className="mt-1 text-slate-700">Responsibility not recorded. These records belong to the company. {overview.eligible_company_buyers===0?'No active buyer can manage them; keep them under Admin oversight.':`${overview.eligible_company_buyers} active ${overview.eligible_company_buyers===1?'buyer can':'buyers can'} manage this work.`}</p>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm font-semibold text-blue-800">View unassigned work</summary>
        <WorkList work={overview.unassigned_work}/>
      </details>
    </section>}
  </div>;
}
