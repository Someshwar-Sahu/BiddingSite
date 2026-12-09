import { useId, useRef, useState } from 'react';
import { AmendmentComparison, AmendmentDialog, AmendmentFacts, useAmendmentDetail } from '../../components/AmendmentDetails';

export function AmendmentReview({id,onClose,onDecided}:{id:string;onClose:()=>void;onDecided:()=>void}) {
  const endpoint=`/api/admin/amendments/${encodeURIComponent(id)}`;
  const {item,error:loadError}=useAmendmentDetail(endpoint);
  const [note,setNote]=useState('');
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const [intent,setIntent]=useState<'approve'|'reject'|null>(null);
  const pending=useRef(false);
  const noteId=useId();

  async function decide(action:'approve'|'reject') {
    if (pending.current||!item||item.status!=='pending_review'||(action==='approve'&&!item.review?.token)) return;
    pending.current=true;setSaving(true);setError('');
    try {
      const res=await fetch(`${endpoint}/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({admin_notes:note,review_token:item.review?.token})});
      const result=await res.json().catch(()=>({}));
      if (!res.ok) throw new Error(result.error||'The amendment decision could not be recorded.');
      onDecided();onClose();
    } catch(err) {
      setError(err instanceof Error?err.message:'The amendment decision could not be recorded.');
    } finally {pending.current=false;setSaving(false);}
  }

  return <AmendmentDialog title="Review Tender Amendment" onClose={onClose} canClose={!saving}>
    {loadError?<p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">{loadError} Close this window to return to pending requests.</p>:
      !item?<p role="status">Loading amendment…</p>:<>
        <AmendmentFacts item={item}/>
        <section className="space-y-2">
          <h3 className="font-bold text-slate-900">{item.review?.live?'Current and proposed values':'Requested changes'}</h3>
          <AmendmentComparison changes={item.review?.changes??item.requested_changes} before={item.review?.live?'Current':'Original'} after="Proposed"/>
          {!item.review?.live && !item.has_original && <p className="text-xs text-slate-600">Original values were not recorded.</p>}
        </section>
        {item.applied_changes && <section className="space-y-2">
          <h3 className="font-bold text-slate-900">Applied changes</h3>
          <AmendmentComparison changes={item.applied_changes} before="Before approval" after="Applied"/>
        </section>}
        {item.review?.blocked && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950">{item.review.blocked}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900">{error}</p>}
        {item.status==='pending_review' && <div className="space-y-3 border-t border-slate-200 pt-3">
          <label htmlFor={noteId} className="block font-semibold text-slate-800">Admin remarks</label>
          <textarea id={noteId} value={note} onChange={event=>setNote(event.target.value)} rows={2} disabled={saving}
            className="w-full rounded-lg border border-slate-300 p-2.5 focus-visible:ring-2 focus-visible:ring-blue-600"/>
          {intent && <p role="status" className="rounded-lg bg-slate-100 p-3 text-slate-800">{intent==='approve'?
            'Confirm that you have reviewed the proposed changes above. They will be applied to the scheduled auction.':
            'Declining preserves the current auction settings.'}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            {intent?<><button type="button" disabled={saving} onClick={()=>setIntent(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold">Back</button>
              <button type="button" disabled={saving} onClick={()=>void decide(intent)} className={`rounded-lg px-4 py-2 font-bold text-white disabled:opacity-50 ${intent==='approve'?'bg-emerald-700':'bg-red-700'}`}>
                {saving?'Saving…':intent==='approve'?'Confirm & Apply':'Decline Request'}</button></>:
              <><button type="button" onClick={()=>{setError('');setIntent('reject');}} className="rounded-lg border border-red-200 px-4 py-2 font-semibold text-red-800">Decline</button>
              <button type="button" disabled={!item.review?.token} onClick={()=>{setError('');setIntent('approve');}}
                className="rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white disabled:opacity-50">Approve & Auto-Apply</button></>}
          </div>
        </div>}
      </>}
  </AmendmentDialog>;
}
