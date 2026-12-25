import { useEffect, useState, type FormEvent } from 'react';
import { SearchableSelect } from '../../components/SearchableSelect';

export type Company = {id:string;name:string;gstin?:string|null};
export type Directory = {companies:Company[];suggestions:Company[]};
export type Result = {setupUrl?:string;emailSent?:boolean};
export const field='mt-1 w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500';
export const primary='rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50';
export const secondary='rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-blue-50 disabled:opacity-50';
export const panel='rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';

export async function read<T>(url:string,init?:RequestInit):Promise<T> {
  const response=await fetch(url,init);
  const result=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(result?.error || 'Unable to complete the request.');
  return result as T;
}
export const post=<T,>(url:string,body:unknown)=>read<T>(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
export const errorMessage=(error:unknown)=>error instanceof Error?error.message:'Unable to complete the request.';

export function CompanyIdentity({company}:{company:Company}) {
  return <><span className="block break-words font-semibold text-slate-900">{company.name}</span><span className="block break-all text-xs text-slate-600">{company.id}{company.gstin && ` · GSTIN ${company.gstin}`}</span></>;
}

export function CompanyPicker({directory,value,onChange,label='Search all companies',disabled=false,allowClear=true,required=false}: {
  directory:Directory;value:string;onChange:(id:string)=>void;label?:string;disabled?:boolean;allowClear?:boolean;required?:boolean;
}) {
  return <div className="space-y-3">
    {directory.suggestions.length>0 && <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
      <p className="mb-2 text-sm font-bold text-slate-900">Suggested companies</p>
      <div className="grid gap-2 sm:grid-cols-2">{directory.suggestions.map(company=><button key={company.id} type="button" disabled={disabled}
        className="rounded-lg border border-blue-100 bg-white p-2 text-left hover:border-blue-400" onClick={()=>onChange(company.id)}><CompanyIdentity company={company}/></button>)}</div>
    </div>}
    <SearchableSelect options={directory.companies.map(company=>({
      id:company.id,primary:company.name,secondary:company.id+(company.gstin?' · GSTIN '+company.gstin:''),
      searchFields:[company.name,company.id,company.gstin??''],
    }))} value={value} onChange={onChange} label={label} disabled={disabled} required={required} allowClear={allowClear}
      placeholder="Company name, organization ID or GSTIN" emptyMessage="No companies match this search." resultsLabel="Matching companies"/>
  </div>;
}

export function ActivationResult({result}:{result:Result}) {
  const [notice,setNotice]=useState('');
  if (!result.setupUrl) return <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">Decision recorded. {result.emailSent===false?'Email delivery failed. Contact the applicant through an approved channel.':''}</p>;
  const url=result.setupUrl;
  return <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
    <p role="status" className="font-semibold text-emerald-900">{result.emailSent?'Invitation sent. Account pending activation.':'Account pending activation. Share the invitation securely.'}</p>
    <label className="block">Activation link<input className={field} value={url} readOnly onFocus={event=>event.currentTarget.select()} /></label>
    <button type="button" className={secondary} onClick={()=>void navigator.clipboard.writeText(url).then(()=>setNotice('Copied.')).catch(()=>setNotice('Select and copy the link from the field.'))}>Copy activation link</button>
    {notice && <p role="status">{notice}</p>}
  </div>;
}

export function EmployeeForm({company,directory,onAdded}: {company?:Company;directory?:Directory;onAdded?:()=>void}) {
  const [selected,setSelected]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<Result|null>(null);
  const id=company?.id??selected;
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!id || busy) return;
    const form=event.currentTarget;
    const data=new FormData(form);
    setBusy(true);setError('');setResult(null);
    try {
      setResult(await post<Result>(`/api/admin/companies/${encodeURIComponent(id)}/employees`,{
        full_name:data.get('full_name'),email:data.get('email'),phone:data.get('phone'),verified:data.has('verified'),
      }));
      form.reset();onAdded?.();
    } catch(error) {setError(errorMessage(error));}
    finally {setBusy(false);}
  }
  return <section className={`${panel} space-y-4`}>
    <div className="border-b border-slate-100 pb-3">
      <h2 className="text-lg font-bold text-slate-900">Add Employee to Existing Company</h2>
      <p className="mt-1 text-sm text-slate-600">Confirm company membership before issuing an invitation to the employee’s work email.</p>
    </div>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-800">{error}</p>}
    <form onSubmit={submit} className="max-w-2xl">
      <fieldset disabled={busy} className="space-y-4">
        {company?<div className="rounded-xl bg-slate-50 p-3"><CompanyIdentity company={company}/></div>:directory && <CompanyPicker directory={directory} value={selected} onChange={setSelected}/>}
        <div className="grid gap-3 text-sm font-semibold text-slate-800 sm:grid-cols-2">
          <label>Employee name<input className={field} name="full_name" maxLength={120} autoComplete="name" required /></label>
          <label>Employee email<input className={field} name="email" type="email" maxLength={254} autoComplete="email" required /></label>
          <label>Phone (optional)<input className={field} name="phone" type="tel" maxLength={40} autoComplete="tel" /></label>
        </div>
        <label className="flex items-start gap-2"><input type="checkbox" name="verified" className="mt-1" required />I confirm the employee belongs to the selected company.</label>
        <button type="submit" disabled={!id || busy} className={primary}>{busy?'Adding…':'Add Employee'}</button>
      </fieldset>
    </form>
    {result && <ActivationResult result={result}/>}
  </section>;
}
