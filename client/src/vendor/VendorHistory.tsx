import {AuctionBadge,type TypeFilter} from '../components/AuctionType';
import {useEffect,useState} from 'react';
const actionClass='inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100';
function AccountBadge({children,tone}:{children:React.ReactNode;tone?:string}) {
  return <span className={'rounded-full px-3 py-1 text-xs font-semibold '+(tone==='attention'?'bg-amber-100 text-amber-900':tone==='success'?'bg-emerald-100 text-emerald-900':'bg-slate-100 text-slate-800')}>{children}</span>
}
import {tenderTimeLabel} from '../types/tender-schedule';

type HistoryRow={auction_type:"forward"|"reverse";auctionId:string;title:string;status:'ended'|'cancelled';currentEnd:string;customerName:string;totalLots:number;myL1Wins:number};

function HistoryTable({query,total,typeFilter,status,setStatus}:{query:string;total:number;typeFilter:TypeFilter;status:string;setStatus:(s:string)=>void}) {
  const [page,setPage]=useState(0);
  const [result,setResult]=useState<{rows:HistoryRow[];more:boolean;total:number}>();
  const [error,setError]=useState('');
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    const request=new AbortController();
    setResult(undefined);setError('');
    fetch('/api/vendor/tenders/history?'+new URLSearchParams({q:query,status,auction_type:typeFilter,page:String(page)}),{signal:request.signal})
      .then(async response=>{
        if (!response.ok) throw new Error('Could not load your auction history.');
        return response.json();
      }).then(data=>{if(!request.signal.aborted)setResult(data);})
      .catch(failure=>{if(!request.signal.aborted)setError(failure.message);});
    return ()=>request.abort();
  },[query,status,typeFilter,page,reload,total]);
  return <section aria-label="Closed tenders and bidder reports" className={'rounded-xl border border-slate-200 bg-white text-slate-900'+' space-y-3 p-4'}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-bold">Closed Tenders &amp; Bidder Reports {result && `(${result.total})`}</h2>
      <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">History status
        <select className="rounded-md border border-slate-300 bg-white p-2" value={status} onChange={event=>{setStatus(event.target.value);setPage(0);}}>
          <option value="">All closed tenders</option><option value="ended">Concluded</option><option value="cancelled">Cancelled</option>
        </select>
      </label>
    </header>
    <p className="text-sm text-slate-700">For an official copy, contact NexTrade Operations with the auction reference.</p>
    {error?<p role="alert">{error} <button type="button" className={actionClass} onClick={()=>setReload(value=>value+1)}>Retry</button></p>:
      !result?<p role="status">Loading auction history…</p>:
      result.rows.length===0?<p className="text-sm text-slate-700">{total?'No closed tenders match these filters.':'No concluded tender history yet.'}</p>:
        <div className="overflow-x-auto rounded-lg border border-slate-200" role="region" aria-label="Bidder auction history" tabIndex={0}>
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead><tr>{['Auction','Status','Closed (IST)','Participation'].map(label=><th key={label} scope="col" className="p-3">{label}</th>)}</tr></thead>
            <tbody>{result.rows.map(row=><tr key={row.auctionId} className="border-t border-slate-200">
              <th scope="row" className="p-3"><span className="block"><AuctionBadge type={row.auction_type}/>{row.title}</span><span className="text-xs font-normal text-slate-700">{row.auctionId} · {row.customerName}</span></th>
              <td className="p-3"><AccountBadge tone={row.status==='cancelled'?'attention':'neutral'}>{row.status==='cancelled'?'Cancelled':'Concluded'}</AccountBadge></td>
              <td className="p-3 text-xs">{tenderTimeLabel(row.currentEnd)}</td>
              <td className="p-3 text-xs">{row.totalLots} lots{row.myL1Wins>0&&<p>{row.auction_type==='forward'?'H1':'L1'} on {row.myL1Wins} lots, subject to {row.auction_type==='forward'?'seller':'buyer'} approval</p>}</td>
            </tr>)}</tbody>
          </table>
        </div>}
    {(page>0||result?.more)&&<nav aria-label="Bidder history pages" className="flex items-center gap-3 text-sm">
      <button type="button" className={actionClass+' disabled:opacity-60'} disabled={page===0||!result} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page+1}</span>
      <button type="button" className={actionClass+' disabled:opacity-60'} disabled={!result?.more} onClick={()=>setPage(page+1)}>Next</button>
    </nav>}
  </section>;
}

export function VendorHistory({search,total,typeFilter}:{search:string;total:number;typeFilter:TypeFilter}) {
  const [status,setStatus]=useState('');
  const [query,setQuery]=useState(search);
  useEffect(()=>{
    const timer=window.setTimeout(()=>setQuery(search.trim()),200);
    return ()=>window.clearTimeout(timer);
  },[search]);
  return <HistoryTable key={JSON.stringify([query,typeFilter])} typeFilter={typeFilter} status={status} setStatus={setStatus} query={query} total={total}/>;
}

