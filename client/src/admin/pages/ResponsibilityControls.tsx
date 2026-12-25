import { useEffect, useState } from 'react';
import { SearchableSelect } from '../../components/SearchableSelect';
import { AmendmentDialog } from '../../components/AmendmentDetails';
import { tenderTimeLabel } from '../../types/tender-schedule';
import { errorMessage, field, post, primary, read, secondary } from './CompanyPeople';

export type ResponsibleEmployee = {id:string;full_name:string;email:string};
export type ResponsibilityWork = {id:string;title:string;status:string;kind:'tender'|'auction';responsible_user_id:string|null;
  responsibility_version:number;author_id:string|null;responsible_name:string|null;responsible_status:string|null};

export function useResponsibilityCandidates(companyId:string) {
  const [state,setState]=useState<{companyId:string;employees:ResponsibleEmployee[];error:string}|null>(null);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if (!companyId) return;
    const controller=new AbortController();
    read<{employees:ResponsibleEmployee[]}>(`/api/admin/companies/${encodeURIComponent(companyId)}/responsibility-candidates`,{signal:controller.signal})
      .then(({employees})=>{if(!controller.signal.aborted)setState({companyId,employees,error:''});})
      .catch(error=>{if(!controller.signal.aborted)setState({companyId,employees:[],error:errorMessage(error)});});
    return ()=>controller.abort();
  },[companyId,attempt]);
  const current=state?.companyId===companyId?state:null;
  return {employees:current?.employees??[],error:current?.error??'',loading:Boolean(companyId&&!current),
    retry:()=>{setState(null);retry(value=>value+1);}};
}

export function ResponsibilityPicker({employees,value,onChange,label='Responsible employee',disabled=false,loading=false}:
  {employees:ResponsibleEmployee[];value:string;onChange:(id:string)=>void;label?:string;disabled?:boolean;loading?:boolean}) {
  return <SearchableSelect options={employees.map(employee=>({id:employee.id,primary:employee.full_name,secondary:employee.email}))}
    value={value} onChange={onChange} label={label} required disabled={disabled} loading={loading}
    placeholder={disabled?'Select a company first':'Search by name or email'}
    emptyMessage={employees.length?'No eligible employees match your search.':'No eligible employees are available.'}/>;

}

export function AssignmentDialog({companyId,work,authorName,onClose,onSaved}:
  {companyId:string;work:ResponsibilityWork;authorName?:string;onClose:()=>void;onSaved:()=>void}) {
  const {employees,error,loading,retry}=useResponsibilityCandidates(companyId);
  const [replacement,setReplacement]=useState('');
  const [reason,setReason]=useState('');
  const [failure,setFailure]=useState('');
  const [saving,setSaving]=useState(false);
  const candidates=employees.filter(employee=>employee.id!==work.responsible_user_id);
  const replacementEligible=candidates.some(employee=>employee.id===replacement);
  async function submit() {
    if (!replacementEligible || !reason.trim() || saving) return;
    setSaving(true);setFailure('');
    try {
      await post(`/api/admin/companies/${encodeURIComponent(companyId)}/responsibilities/${work.kind}/${encodeURIComponent(work.id)}`,
        {employee_id:replacement,expected_version:work.responsibility_version,reason,confirmed:true});
      onSaved();onClose();
    } catch(error) {setFailure(errorMessage(error));}
    finally {setSaving(false);}
  }
  return <AmendmentDialog title={work.responsible_user_id?'Reassign responsibility':'Assign responsibility'} onClose={onClose} canClose={!saving}>
    <p className="font-bold text-slate-900">{work.title}</p>
    <p className="text-xs text-slate-600">{work.kind} · {work.id} · {work.status.replace(/_/g,' ')}</p>
    <p>Current responsibility: {work.responsible_name || 'Unassigned'}{work.responsible_status&&work.responsible_status!=='active'?' (inactive)':''}</p>
    {work.kind==='tender' || work.author_id ? <p>Original author: {authorName || 'Unavailable'}</p> : null}
    <form className="space-y-3" onSubmit={event=>{event.preventDefault();void submit();}}>
      <ResponsibilityPicker employees={candidates}
        value={replacement} onChange={setReplacement} loading={loading} disabled={saving}/>
      {error && <p role="alert" className="text-red-800">{error} <button type="button" className={secondary} onClick={retry}>Retry</button></p>}
      <label className="block font-semibold">Assignment reason<textarea className={field} value={reason} required maxLength={500}
        disabled={saving} onChange={event=>setReason(event.target.value)}/></label>
      {failure&&<p role="alert" className="text-red-800">{failure}</p>}
      <p className="text-sm text-slate-600">Future actions and notices for this work follow the selected employee. Company ownership and original authorship are preserved.</p>
      <div className="flex flex-wrap justify-end gap-2"><button className={secondary} type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button className={primary} type="submit" disabled={saving||!replacementEligible||!reason.trim()}>Confirm assignment</button></div>
    </form>
  </AmendmentDialog>;
}

type AssignmentEvent={id:string;record_kind:string;record_id:string;previous_user_id:string|null;previous_name:string|null;
  next_name:string|null;actor_name:string|null;created_at:string;reason:string};
type HistoryPage={entries:AssignmentEvent[];total:number;pageSize:number};

export function ResponsibilityHistory({companyId,onClose}:{companyId:string;onClose:()=>void}) {
  const [page,setPage]=useState(1);
  const [result,setResult]=useState<HistoryPage|null>(null);
  const [error,setError]=useState('');
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setResult(null);setError('');
    read<HistoryPage>(`/api/admin/companies/${encodeURIComponent(companyId)}/responsibility-history?page=${page}`,{signal:controller.signal})
      .then(data=>{if(!controller.signal.aborted)setResult(data);})
      .catch(error=>{if(!controller.signal.aborted)setError(errorMessage(error));});
    return ()=>controller.abort();
  },[companyId,page,attempt]);
  const last=result?Math.max(1,Math.ceil(result.total/result.pageSize)):page;
  return <AmendmentDialog title="Assignment history" onClose={onClose}>
    {error?<p role="alert" className="text-red-800">{error} <button type="button" className={secondary} onClick={()=>retry(value=>value+1)}>Retry</button></p>:
      !result?<p role="status">Loading assignment history…</p>:
      result.entries.length?<ol className="divide-y divide-slate-200">{result.entries.map(item=><li key={item.id} className="space-y-1 py-3">
        <p className="break-words font-bold text-slate-900">{item.record_kind} · {item.record_id}</p>
        <p>{item.previous_name || (item.previous_user_id?'Former employee':'Unassigned')} → {item.next_name || 'Former employee'}</p>
        <p className="text-xs text-slate-600">{item.actor_name || 'Actor unavailable'} · {tenderTimeLabel(item.created_at)}</p>
        <p className="break-words">{item.reason}</p>
      </li>)}</ol>:<p>No assignment history on this page.</p>}
    <nav aria-label="Assignment history pages" className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={secondary} disabled={page<=1||!result} onClick={()=>setPage(page-1)}>Previous</button>
      <span className="text-xs" aria-live="polite">Page {page} of {last}</span>
      <button type="button" className={secondary} disabled={page>=last||!result} onClick={()=>setPage(page+1)}>Next</button>
    </nav>
  </AmendmentDialog>;
}
