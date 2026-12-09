import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { createPortal } from 'react-dom';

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

export function CompanyPicker({directory,value,onChange,label='Search all companies',disabled=false,allowClear=true}: {
  directory:Directory;value:string;onChange:(id:string)=>void;label?:string;disabled?:boolean;allowClear?:boolean;
}) {
  const id=useId();
  const anchor=useRef<HTMLInputElement>(null);
  const popup=useRef<HTMLDivElement>(null);
  const list=useRef<HTMLUListElement>(null);
  const [query,setQuery]=useState('');
  const [open,setOpen]=useState(false);
  const [highlight,setHighlight]=useState(-1);
  const [position,setPosition]=useState<CSSProperties>();
  const selected=directory.companies.find(company=>company.id===value);
  const term=query.trim().toLowerCase();
  const matches=directory.companies.filter(company=>[company.name,company.id,company.gstin??''].some(x=>x.toLowerCase().includes(term)));
  function select(company:Company) {
    anchor.current?.focus();
    onChange(company.id);setQuery('');setHighlight(-1);setOpen(false);
  }
  useLayoutEffect(()=>{
    if (!open || disabled) return;
    const viewport=window.visualViewport;
    function place() {
      const input=anchor.current?.getBoundingClientRect();
      if (!input) return;
      const top=viewport?.offsetTop??0;
      const bottom=top+(viewport?.height??window.innerHeight);
      const below=bottom-input.bottom-8;
      const above=input.top-top-8;
      if (input.bottom<top || input.top>bottom) {setOpen(false);return;}
      const opensAbove=below<224 && above>below;
      const viewportLeft=viewport?.offsetLeft??0;
      const viewportWidth=viewport?.width??window.innerWidth;
      const width=Math.min(input.width,viewportWidth);
      const left=Math.max(viewportLeft,Math.min(input.left,viewportLeft+viewportWidth-width));
      setPosition({left,width,
        maxHeight:Math.max(0,Math.min(264,opensAbove?above:below)),
        ...(opensAbove?{bottom:window.innerHeight-input.top+4}:{top:input.bottom+4})});
    }
    function outside(event:PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target) && !popup.current?.contains(event.target)) {
        setOpen(false);setHighlight(-1);
      }
    }
    place();
    const observer=new ResizeObserver(place);
    if (anchor.current) observer.observe(anchor.current);
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    viewport?.addEventListener('resize',place);
    viewport?.addEventListener('scroll',place);
    document.addEventListener('pointerdown',outside);
    return ()=>{
      observer.disconnect();
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',place,true);
      viewport?.removeEventListener('resize',place);
      viewport?.removeEventListener('scroll',place);
      document.removeEventListener('pointerdown',outside);
    };
  },[open,disabled]);
  useEffect(()=>{
    const results=list.current;
    const option=results?.children[highlight] as HTMLElement|undefined;
    if (!results || !option) return;
    const offset=option.offsetTop;
    if (offset<results.scrollTop) results.scrollTop=offset;
    else if (offset+option.offsetHeight>results.scrollTop+results.clientHeight)
      results.scrollTop=offset+option.offsetHeight-results.clientHeight;
  },[open,highlight]);
  return <div className="space-y-3">
    {directory.suggestions.length>0 && <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
      <p className="mb-2 text-sm font-bold text-slate-900">Suggested companies</p>
      <div className="grid gap-2 sm:grid-cols-2">{directory.suggestions.map(company=><button key={company.id} type="button" className="rounded-lg border border-blue-100 bg-white p-2 text-left hover:border-blue-400" onClick={()=>select(company)}><CompanyIdentity company={company}/></button>)}</div>
    </div>}
    <div className="max-w-xl">
      <label htmlFor={id} className="text-sm font-semibold text-slate-800">{label}</label>
      <input ref={anchor} id={id} role="combobox" type="search" disabled={disabled} autoComplete="off" value={query} placeholder="Company name, organization ID or GSTIN" className={field}
        aria-expanded={open && !disabled} aria-autocomplete="list" aria-controls={open && !disabled?`${id}-matches`:undefined} aria-activedescendant={open && !disabled && matches[highlight]?`${id}-${highlight}`:undefined}
        onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={event=>{setQuery(event.target.value);setOpen(true);setHighlight(-1);}}
        onKeyDown={event=>{
          if (event.key==='Tab') {setOpen(false);setHighlight(-1);return;}
          if (event.key==='Escape' && open) {event.preventDefault();event.stopPropagation();setOpen(false);setHighlight(-1);return;}
          if (event.key==='ArrowDown'||event.key==='ArrowUp') {
            event.preventDefault();setOpen(true);
            if (matches.length) setHighlight(i=>event.key==='ArrowDown'?(i+1)%matches.length:(i<=0?matches.length-1:i-1));
          } else if (event.key==='Enter' && open) {
            event.preventDefault();if (matches[highlight]) select(matches[highlight]);
          }
        }} />
      {open && !disabled && position && createPortal(<div ref={popup} style={position} className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
        <ul ref={list} id={`${id}-matches`} role="listbox" aria-label="Matching companies" className="relative overflow-y-auto overscroll-contain p-1">
          {matches.map((company,index)=><li key={company.id} id={`${id}-${index}`} role="option" aria-selected={value===company.id} onMouseDown={event=>event.preventDefault()} onClick={()=>select(company)} className={`cursor-pointer rounded-lg px-3 py-2 ${highlight===index?'bg-blue-100':'hover:bg-slate-50'}`}><CompanyIdentity company={company}/></li>)}
        </ul>
        {matches.length===0 && <p role="status" className="p-3 text-sm text-slate-600">No companies match this search.</p>}
      </div>,document.body)}
    </div>
    {selected && <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3" role="status">
      <div><span className="text-xs font-semibold text-emerald-900">Selected company</span><CompanyIdentity company={selected}/></div>
      {allowClear && !disabled && <button className={secondary} type="button" onClick={()=>onChange('')}>Clear selection</button>}
    </div>}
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
