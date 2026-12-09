import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Amendment, AmendmentChange } from '../types/procurement';
import { tenderTimeLabel } from '../types/tender-schedule';

export const amendmentCategories:Record<Amendment['amendment_type'],string>={
  reschedule:'Reschedule auction',quantity_ceiling:'Lot quantities and reserves',delivery_terms:'Delivery and commercial terms',
  comprehensive:'Comprehensive revision',general:'General request',
};
export const amendmentStatuses:Record<Amendment['status'],string>={pending_review:'Pending',approved:'Approved',rejected:'Declined'};

export function AmendmentStatus({status}:{status:Amendment['status']}) {
  const color=status==='approved'?'bg-emerald-50 text-emerald-800':status==='rejected'?'bg-red-50 text-red-800':'bg-amber-50 text-amber-900';
  return <span className={`inline-flex rounded-full px-2 py-1 text-xs font-bold ${color}`}>{amendmentStatuses[status]}</span>;
}

function text(value:AmendmentChange['before'],kind:AmendmentChange['kind']) {
  if (value===null || value==='') return '—';
  if (kind==='time') return tenderTimeLabel(String(value));
  if (kind==='money') return '₹'+Number(value).toLocaleString('en-IN');
  if (kind==='minutes') return `${value} min`;
  return String(value);
}

export function AmendmentComparison({changes,before='Original',after='Requested'}:{changes:AmendmentChange[];before?:string;after?:string}) {
  if (!changes.length) return <p className="text-sm text-slate-600">No parameter changes were recorded.</p>;
  return <div className="max-h-64 overflow-auto rounded-xl border border-slate-200" tabIndex={0}>
    <table className="w-full table-fixed text-left text-xs">
      <thead className="sticky top-0 bg-slate-100 text-slate-700">
        <tr><th scope="col" className="w-1/3 p-2">Parameter</th><th scope="col" className="p-2">{before}</th><th scope="col" className="p-2">{after}</th></tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {changes.map(change=>{
          const previous=text(change.before,change.kind), requested=text(change.proposed,change.kind);
          return <tr key={change.key} className="[overflow-wrap:anywhere]">
            <th scope="row" className="p-2 align-top font-semibold text-slate-900">{change.label}</th>
            <td className="whitespace-pre-wrap p-2 align-top text-slate-600">{previous}</td>
            <td className={`whitespace-pre-wrap p-2 align-top ${previous!==requested?'bg-blue-50 font-semibold text-blue-950':'text-slate-600'}`}>{requested}</td>
          </tr>;
        })}
      </tbody>
    </table>
  </div>;
}

export function AmendmentFacts({item}:{item:Amendment}) {
  return <div className="space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="break-words font-bold text-slate-900">{item.auction_title||item.auction_id}</h3>
        <p className="break-all text-xs text-slate-600">{item.auction_id} · {amendmentCategories[item.amendment_type]}</p></div>
      <AmendmentStatus status={item.status}/>
    </div>
    <dl className="grid gap-2 text-xs sm:grid-cols-2">
      <div><dt className="font-bold text-slate-800">Corporate buyer</dt><dd>{item.customer_org_name||'—'}</dd></div>
      <div><dt className="font-bold text-slate-800">Requested by</dt><dd>{item.requested_by_name||'Not recorded'}</dd></div>
      <div><dt className="font-bold text-slate-800">Submitted</dt><dd>{tenderTimeLabel(item.created_at)}</dd></div>
      {item.decided_at && <div><dt className="font-bold text-slate-800">Decision</dt><dd>{amendmentStatuses[item.status]} · {tenderTimeLabel(item.decided_at)}</dd></div>}
    </dl>
    <div className="rounded-lg bg-slate-50 p-2.5">
      <p className="text-xs font-bold text-slate-800">Business justification</p>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">{item.reason}</p>
    </div>
    {item.admin_notes && <div className="rounded-lg bg-blue-50 p-2.5 text-sm"><strong>Admin remarks</strong><p className="whitespace-pre-wrap break-words">{item.admin_notes}</p></div>}
    <p className="break-all text-xs text-slate-600">Amendment reference · {item.id}</p>
  </div>;
}

export function useAmendmentDetail(url:string) {
  const [item,setItem]=useState<Amendment|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    setItem(null);setError('');
    const controller=new AbortController();
    fetch(url,{signal:controller.signal}).then(async res=>{
      if (!res.ok) throw new Error(res.status===404?'This amendment is unavailable.':'Unable to load this amendment. Try again.');
      return res.json();
    }).then(data=>{if (!controller.signal.aborted) setItem(data.amendment);})
      .catch(err=>{if (!controller.signal.aborted) setError(err.message);});
    return ()=>controller.abort();
  },[url]);
  return {item,error};
}

export function AmendmentDialog({title,onClose,children,canClose=true}:{title:string;onClose:()=>void;children:ReactNode;canClose?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null), titleId=useId();
  useEffect(()=>{
    const dialog=ref.current;
    dialog?.showModal();
    return ()=>{dialog?.close();};
  },[]);
  function dismiss() {if (canClose) {ref.current?.close();onClose();}}
  return <dialog ref={ref} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();dismiss();}}
    className="m-auto max-h-[88dvh] w-[calc(100%_-_1.5rem)] max-w-3xl overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-sm text-slate-700 shadow-2xl backdrop:bg-slate-950/60">
    <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
      <h2 id={titleId} className="font-bold text-slate-900">{title}</h2>
      <button type="button" onClick={dismiss} disabled={!canClose} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 disabled:opacity-50">Close</button>
    </header>
    <div className="space-y-4 p-4">{children}</div>
  </dialog>;
}
