import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ConfirmModal } from '../../components/ConfirmModal';
import { ActivationResult, CompanyIdentity, CompanyPicker, EmployeeForm, errorMessage, field, panel, post, primary, read, secondary, type Company, type Directory, type Result } from './CompanyPeople';

type Registration = {id:string;company_name:string;applicant_name:string;email:string;phone?:string;gstin?:string;
  status:string;activation_status?:string;selected_company_name?:string;company_id?:string;decided_at?:string;
  decided_by?:string;decision_reason?:string;created_at:string;email_verified_at?:string;legacy_registration:number};
const filters=[['pending','Pending'],['approved_existing','Approved · Existing'],['approved_new','Approved · New'],['rejected','Rejected']];
const decisionLabels:Record<string,string>={approve_existing:'Approve as Employee of Existing Company',approve_new:'Approve as Separate New Company',reject:'Reject Request'};
const showTime=(value:string)=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})
  .format(new Date(value.includes('T')?value:`${value.replace(' ','T')}Z`))+' IST';

function ReviewForm({request,onDecision}: {request:Registration;onDecision:(result:Result)=>void}) {
  const actionId=useId();
  const [directory,setDirectory]=useState<Directory|null>(null);
  const [action,setAction]=useState('');
  const [company,setCompany]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [decision,setDecision]=useState<{action:string;company_id?:string;verified:boolean;reason:FormDataEntryValue|null}|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    read<Directory>(`/api/admin/registration-requests/${encodeURIComponent(request.id)}/matches`,{signal:controller.signal})
      .then(setDirectory).catch(()=>{if (!controller.signal.aborted) setError('Could not load matches. Close and reopen the request to retry.');});
    return ()=>controller.abort();
  },[request.id]);
  function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    if (!action || (action==='approve_existing' && !company)) return;
    setDecision({action,...(action==='approve_existing'?{company_id:company}:{}),verified:data.has('verified'),reason:data.get('reason')||''});
  }
  async function confirm() {
    if (!decision || busy) return;
    setBusy(true);setError('');
    try {onDecision(await post<Result>(`/api/admin/registration-requests/${encodeURIComponent(request.id)}/decision`,decision));}
    catch(error) {setError(errorMessage(error));setDecision(null);}
    finally {setBusy(false);}
  }
  const chosen=directory?.companies.find(item=>item.id===company);
  return <form onSubmit={prepare} className="mt-4 max-w-3xl rounded-xl border border-slate-200 bg-slate-50 p-4">
    <fieldset disabled={busy} className="space-y-4">
      <legend className="mb-2 text-sm font-bold text-slate-900">Registration decision</legend>
      <div className="max-w-lg"><label htmlFor={actionId} className="font-semibold">Action</label><select id={actionId} className={field} required value={action} onChange={event=>{setAction(event.target.value);setCompany('');}}>
        <option value="">Choose an action</option>{Object.entries(decisionLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></div>
      {!directory && !error && <p role="status">Loading possible matches…</p>}
      {directory && action!=='approve_existing' && <div className="rounded-xl border border-slate-200 bg-white p-3">
        <p className="font-semibold">Possible matches</p>
        {directory.suggestions.length?<ul className="mt-2 grid gap-2 sm:grid-cols-2">{directory.suggestions.map(item=><li key={item.id} className="rounded-lg bg-slate-50 p-2"><CompanyIdentity company={item}/></li>)}</ul>:
          <p className="mt-1 text-slate-600">No close matches. Search the full directory under existing-company approval.</p>}
      </div>}
      {action==='approve_existing' && directory && <CompanyPicker directory={directory} value={company} onChange={setCompany} />}
      {action==='approve_new' && <p>Create a separate organization for <strong>{request.company_name}</strong>.</p>}
      {action && action!=='reject' && <label className="flex items-start gap-2"><input type="checkbox" name="verified" className="mt-1" required />I verified the applicant’s company relationship and confirm this approval.</label>}
      {action && <label className="block">Decision note {action==='reject'?'(required)':'(optional)'}<textarea className={field} name="reason" maxLength={500} required={action==='reject'} /></label>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
      <button type="submit" className={primary} disabled={!action || (action==='approve_existing' && !company)}>Review Decision</button>
    </fieldset>
    <ConfirmModal isOpen={!!decision} title="Confirm registration decision" confirmText="Confirm Decision"
      message={`${decisionLabels[action]??''}\n${request.applicant_name} · ${request.email}${chosen?`\n${chosen.name} (${chosen.id})`:''}`}
      variant={action==='reject'?'danger':'primary'} isLoading={busy} onConfirm={()=>void confirm()} onCancel={()=>setDecision(null)}/>
  </form>;
}

function RegistrationQueue() {
  const [status,setStatus]=useState('pending');
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(1);
  const [rows,setRows]=useState<Registration[]|null>(null);
  const [hasMore,setHasMore]=useState(false);
  const [error,setError]=useState('');
  const [selected,setSelected]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState<Result|null>(null);
  useEffect(()=>{
    const controller=new AbortController();
    setRows(null);setError('');
    read<{requests:Registration[];hasMore:boolean}>(`/api/admin/registration-requests?${new URLSearchParams({status,page:String(page),q:search})}`,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) {setRows(data.requests);setHasMore(data.hasMore);}})
      .catch(()=>{if (!controller.signal.aborted) setError('Could not load registration requests.');});
    return ()=>controller.abort();
  },[status,page,revision,search]);
  function filter(value:string) {setPage(1);setSelected(null);setResult(null);setStatus(value);}
  return <section className="space-y-4" aria-label="Registration requests">
    <div className={`${panel} flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between`}>
      <div className="flex flex-wrap gap-2" aria-label="Registration status">{filters.map(([value,label])=><button type="button" key={value} aria-pressed={status===value} className={status===value?primary:secondary} onClick={()=>filter(value)}>{label}</button>)}</div>
      <form className="flex items-end gap-2" onSubmit={event=>{event.preventDefault();setPage(1);setResult(null);setSelected(null);setSearch(query.trim());}}>
        <label className="min-w-0 flex-1">Search registrations<input className={field} value={query} onChange={event=>setQuery(event.target.value)} type="search" placeholder="Company, name or email" /></label>
        <button className={secondary}>Search</button>
      </form>
    </div>
    {result && <ActivationResult result={result}/>}
    {error && <div role="alert" className={`${panel} text-red-800`}>{error} <button className={secondary} type="button" onClick={()=>setRevision(n=>n+1)}>Retry</button></div>}
    {!rows && !error && <p className={panel} role="status">Loading registration requests…</p>}
    {rows?.length===0 && <p className={`${panel} text-slate-600`} role="status">No registrations match the selected status and search.</p>}
    {rows?.map(request=><article key={request.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="break-words text-lg font-bold text-slate-900">{request.company_name}</h2><p className="break-words text-slate-700">{request.applicant_name} · {request.email}</p></div>
        {request.status==='pending' && <button type="button" className={secondary} aria-expanded={selected===request.id} onClick={()=>{setResult(null);setSelected(selected===request.id?null:request.id);}}>{selected===request.id?'Close review':'Review Registration Request'}</button>}
      </div>
      <dl className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="font-bold">Status</dt><dd>{filters.find(([value])=>value===request.status)?.[1]}</dd></div>
        <div><dt className="font-bold">Email verification</dt><dd className={`mt-0.5 inline-block rounded-full px-2 py-0.5 font-semibold ${request.email_verified_at?'bg-emerald-50 text-emerald-900':'bg-amber-50 text-amber-900'}`}>{request.legacy_registration?'Legacy invitation':request.email_verified_at?'Verified':'Pending'}</dd></div>
        <div><dt className="font-bold">Submitted</dt><dd>{showTime(request.created_at)}</dd></div>
        {request.gstin && <div><dt className="font-bold">GSTIN</dt><dd>{request.gstin}</dd></div>}
        {request.phone && <div><dt className="font-bold">Phone</dt><dd>{request.phone}</dd></div>}
      </dl>
      {request.decided_at && <div className="mt-3 space-y-1 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
        <strong>Decision history</strong><p>{showTime(request.decided_at)} · {request.decided_by}</p>
        {request.selected_company_name && <p>{request.selected_company_name} · {request.company_id} · {request.activation_status?.replace(/_/g,' ')}</p>}
        {request.decision_reason && <p className="break-words">{request.decision_reason}</p>}
      </div>}
      {selected===request.id && <ReviewForm request={request} onDecision={response=>{setSelected(null);setResult(response);setRevision(n=>n+1);}}/>}
    </article>)}
    {rows && (page>1 || hasMore) && <nav aria-label="Registration pages" className="flex items-center gap-3">
      <button className={secondary} type="button" disabled={page===1} onClick={()=>{setSelected(null);setPage(n=>n-1);}}>Previous</button><span>Page {page}</span><button className={secondary} type="button" disabled={!hasMore} onClick={()=>{setSelected(null);setPage(n=>n+1);}}>Next</button>
    </nav>}
  </section>;
}

function GlobalEmployeeForm() {
  const [directory,setDirectory]=useState<Directory|null>(null);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setError('');
    read<Company[]>('/api/admin/companies',{signal:controller.signal}).then(companies=>setDirectory({companies,suggestions:[]}))
      .catch(()=>{if (!controller.signal.aborted) setError('Could not load the company directory.');});
    return ()=>controller.abort();
  },[attempt]);
  if (error) return <div className={panel} role="alert">{error} <button className={secondary} onClick={()=>setAttempt(n=>n+1)}>Retry</button></div>;
  return directory?<EmployeeForm directory={directory}/>:<p className={panel} role="status">Loading companies…</p>;
}

export function RegistrationManager() {
  const [params]=useSearchParams();
  const employee=params.get('mode')==='employee';
  return <div className="space-y-4 text-sm">
    <header className={`${panel} space-y-4`}>
      <div><h1 className="text-xl font-bold text-slate-900">{employee?'Company membership':'Corporate registrations'}</h1><p className="mt-1 text-slate-600">{employee?'Link an employee to a specific corporate buyer.':'Verify company membership and decide incoming buyer requests.'}</p></div>
      <nav aria-label="Corporate registration" className="flex flex-wrap gap-2">
        <Link className={secondary} to="/admin/clients">Client Directory</Link>
        <Link className={employee?primary:secondary} aria-current={employee?'page':undefined} to="/admin/registrations?mode=employee">Add Employee to Existing Company</Link>
        <Link className={!employee?primary:secondary} aria-current={!employee?'page':undefined} to="/admin/registrations">Review Registration Requests</Link>
      </nav>
    </header>
    {employee?<GlobalEmployeeForm/>:<RegistrationQueue/>}
  </div>;
}
