import { useEffect, useState } from 'react';
import type { Amendment } from '../../types/procurement';
import { AmendmentComparison, AmendmentDialog, AmendmentFacts, AmendmentStatus, amendmentCategories, useAmendmentDetail } from '../../components/AmendmentDetails';
import { tenderTimeLabel } from '../../types/tender-schedule';
import { customerAuctionsUpdated } from '../../hooks/useNotifications';

import {AuctionBadge,AuctionTypeSelect,type TypeFilter} from '../../components/AuctionType';
type Summary=Pick<Amendment,'auction_type'|'id'|'auction_id'|'auction_title'|'amendment_type'|'created_at'|'status'|'decided_at'|'summary'>;
type Page={amendments:Summary[];total:number;page:number;pageSize:number};
const control='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-blue-600';
const button='rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50';

function HistoricalAmendment({id,onClose}:{id:string;onClose:()=>void}) {
  const {item,error}=useAmendmentDetail(`/api/customer/amendments/${encodeURIComponent(id)}`);
  return <AmendmentDialog title="Amendment details" onClose={onClose}>
    {error?<p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-950">{error} Close this window to return to your amendment history.</p>:
      !item?<p role="status">Loading amendment…</p>:<>
        <AmendmentFacts item={item}/>
        <section className="space-y-2">
          <h3 className="font-bold text-slate-900">Requested changes</h3>
          {!item.has_original && <p className="text-xs text-slate-600">Original values were not recorded for this request.</p>}
          <AmendmentComparison changes={item.requested_changes}/>
        </section>
        {item.status==='approved' && <section className="space-y-2">
          <h3 className="font-bold text-slate-900">Applied changes</h3>
          {item.applied_changes?<AmendmentComparison changes={item.applied_changes} before="Before approval" after="Applied"/>:
            <p className="text-sm text-slate-600">Applied values were not recorded for this decision.</p>}
        </section>}
      </>}
  </AmendmentDialog>;
}

export function AmendmentHistory({detailId,onView}:{detailId:string|null;onView:(id:string|null)=>void}) {
  const [typeFilter,setTypeFilter]=useState<TypeFilter>('');
  const [query,setQuery]=useState('');
  const [status,setStatus]=useState('all');
  const [page,setPage]=useState(1);
  const [data,setData]=useState<Page|null>(null);
  const [error,setError]=useState('');
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const update=()=>setRevision(value=>value+1);
    window.addEventListener(customerAuctionsUpdated,update);
    return ()=>window.removeEventListener(customerAuctionsUpdated,update);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    setData(null);setError('');
    const timer=window.setTimeout(()=>{
      const params=new URLSearchParams({q:query,status,auction_type:typeFilter,page:String(page)});
      fetch('/api/customer/amendments?'+params,{signal:controller.signal}).then(async res=>{
        if (!res.ok) throw new Error('Unable to load amendment history.');
        return res.json() as Promise<Page>;
      }).then(result=>{
        if (controller.signal.aborted) return;
        const last=Math.max(1,Math.ceil(result.total/result.pageSize));
        if (page>last) setPage(last);
        else setData(result);
      }).catch(err=>{if (!controller.signal.aborted) setError(err.message);});
    },200);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[query,status,page,revision,typeFilter]);
  const last=data?Math.max(1,Math.ceil(data.total/data.pageSize)):page;
  return <section aria-label="Tender amendments history" className="space-y-3 text-sm">
    <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="font-bold text-slate-900">Tender Amendments History</h2>
      <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
        <label className="min-w-0 flex-1 text-xs font-semibold text-slate-700">Search amendments
          <input type="search" className={`${control} mt-1 block w-full`} value={query} onChange={event=>{setPage(1);setQuery(event.target.value);}} />
        </label>
        <AuctionTypeSelect value={typeFilter} onChange={value=>{setTypeFilter(value);setPage(1);}}/>
        <button type="button" className="min-h-10 text-xs font-semibold text-blue-800" onClick={()=>{setTypeFilter('');setQuery('');setStatus('all');setPage(1);}}>Reset filters</button>
        <div>
          <label htmlFor="amendment-history-status" className="text-xs font-semibold text-slate-700">Status</label>
          <select id="amendment-history-status" className={`${control} mt-1 block`} value={status} onChange={event=>{setPage(1);setStatus(event.target.value);}}>
            <option value="all">All</option><option value="pending_review">Pending</option><option value="approved">Approved</option><option value="rejected">Declined</option>
          </select>
        </div>
      </div>
    </div>
    {error?<div role="alert" className="rounded-xl bg-red-50 p-4 text-red-900">{error} <button type="button" className={button} onClick={()=>setRevision(value=>value+1)}>Retry</button></div>:
      !data?<p role="status" className="rounded-xl border border-slate-200 bg-white p-4">Loading amendments…</p>:
      !data.total?<p className="rounded-xl border border-dashed border-slate-300 bg-white p-4 text-slate-600">No amendment requests match the selected filters.</p>:<>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[48rem] table-fixed text-left text-xs">
            <thead className="bg-slate-50 text-slate-700"><tr>
              <th scope="col" className="w-[19%] p-3">Auction</th><th scope="col" className="w-[15%] p-3">Category</th>
              <th scope="col" className="w-[14%] p-3">Requested</th><th scope="col" className="w-[18%] p-3">Changes</th>
              <th scope="col" className="w-[10%] p-3">Status</th><th scope="col" className="w-[13%] p-3">Decision date</th><th scope="col" className="p-3">Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">{data.amendments.map(item=><tr key={item.id} className="[overflow-wrap:anywhere]">
              <th scope="row" className="p-3 font-bold text-slate-900"><AuctionBadge type={item.auction_type}/>{item.auction_title||item.auction_id}<span className="block font-normal text-slate-600">{item.auction_id}</span></th>
              <td className="p-3">{amendmentCategories[item.amendment_type]}</td><td className="p-3">{tenderTimeLabel(item.created_at)}</td>
              <td className="p-3">{item.summary.slice(0,2).join(', ')||'General request'}{item.summary.length>2?` +${item.summary.length-2}`:''}</td>
              <td className="p-3"><AmendmentStatus status={item.status}/></td><td className="p-3">{item.decided_at?tenderTimeLabel(item.decided_at):'—'}</td>
              <td className="p-3"><button type="button" className={button} onClick={()=>onView(item.id)}>View Details</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        <nav aria-label="Amendment history pages" className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className={button} disabled={page<=1} onClick={()=>setPage(page-1)}>Previous</button>
          <span className="text-xs font-semibold text-slate-600">Page {page} of {last} · {data.total} {data.total===1?'request':'requests'}</span>
          <button type="button" className={button} disabled={page>=last} onClick={()=>setPage(page+1)}>Next</button>
        </nav>
      </>}
    {detailId && <HistoricalAmendment key={detailId} id={detailId} onClose={()=>onView(null)}/>}
  </section>;
}
