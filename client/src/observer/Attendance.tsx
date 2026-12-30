import {useEffect,useState} from 'react';
import {visibleRefresh} from '../hooks/visibleRefresh';

type Visit={entered:number;departed:number|null;live_since:number|null;interrupted:number};
type Supplier={vendor?:string;name:string;invited:boolean;waiting:boolean;present:boolean;live:boolean;connected:boolean;bids:number;
  first?:number;firstLive?:number;last?:number;duration?:number;reconnects?:number;history?:Visit[];lots?:{lot_number:number;product_name:string;total:number}[]};
type Info={auction_type:'reverse'|'forward';admin:boolean;complete:boolean;invited:number;present:number;live:number;bidders:number;rows?:Supplier[];
  ranking?:{lot_id:string;product_name:string;rank:number;company_name:string;amount:number}[]};
const time=(n?:number|null)=>n==null?'—':new Date(n).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',hour12:false})+' IST';
const status=(r:Supplier,complete:boolean)=>r.connected?'Connected':r.present?'Left':complete?'Never entered':'Unknown';
function download(id:string,data:Info){
  const rows=[['Auction','Bidder ID','Bidder','Invitation','Presence','Waiting','Live','First entry','First live','Last seen','Reconnects','Seconds','Valid bids','By lot','Intervals (IST)']];
  for(const r of data.rows??[]) rows.push([id,r.vendor!,r.name,r.invited?'Active':'Withdrawn',status(r,data.complete),
    r.waiting?'Yes':data.complete?'No':'Unknown',r.live?'Yes':data.complete?'No':'Unknown',time(r.first),time(r.firstLive),time(r.last),
    String(r.reconnects),String(Math.floor((r.duration??0)/1000)),String(r.bids),
    r.lots!.map(l=>'Lot '+l.lot_number+' '+l.product_name+' ('+l.total+')').join(' | '),
    r.history!.map(t=>time(t.entered)+' to '+(t.departed?time(t.departed):'ongoing')+(t.interrupted?' (last observation)':'')).join(' | ')]);
  const csv=rows.map(row=>row.map(v=>'"'+(/^[\s\u0000-\u001f]*[=+@-]/.test(v)?"'":'')+v.replace(/"/g,'""')+'"').join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='attendance-'+id+'.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function Attendance({id,closed}:{id:string;closed:boolean}){
  const [info,setInfo]=useState<Info>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    setInfo(undefined);
    setFailed(false);
    let timer=0;
    async function refresh(){
      try{
        const response=await fetch('/api/auctions/'+encodeURIComponent(id)+'/attendance',{cache:'no-store',signal:controller.signal});
        if(!response.ok) throw Error();
        const result=await response.json();
        if(!controller.signal.aborted){setInfo(result);setFailed(false);}
      }catch{
        if(!controller.signal.aborted){
          setInfo(undefined);setFailed(true);
          if(closed) timer=window.setTimeout(updates.schedule,30000);
        }
      }
    }
    const updates=visibleRefresh(refresh,closed?0:15000);
    updates.schedule();
    return ()=>{updates.stop();controller.abort();window.clearTimeout(timer)};
  },[id,closed]);
  if(!info) return <p className="print:hidden">{failed?'Attendance unavailable. Retrying…':'Loading attendance…'}</p>;
  const metrics = [['Currently invited',info.invited],['Attended',info.present],['Joined live',info.live],['Placed bids',info.bidders]] as const;
  return <section className="print:hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 text-sm text-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-base font-bold">Bidder attendance</h2>
      {info.admin && <button type="button" onClick={()=>download(id,info)} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100">Export attendance CSV</button>}
    </div>
    <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
      {metrics.map(([label,value])=><div key={label} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-slate-50 px-3 py-2">
        <dt className="text-xs font-medium text-slate-600">{label}</dt>
        <dd className="text-lg font-bold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    {!info.complete&&<p className="text-amber-800">Earlier attendance records are incomplete. Counts reflect known activity only.</p>}
    {info.rows && <div className={info.ranking?.length?'grid gap-5 lg:grid-cols-2':''}>
      <div className="min-w-0">
        <h3 className="font-semibold mb-2">Bidders</h3>
        {!info.rows.length && <p className="text-slate-600">No bidder invitations yet.</p>}
        <ul className="divide-y divide-slate-100 max-h-80 overflow-auto">
          {info.rows.map((r,i)=><li key={r.vendor??i} className="py-2 pr-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="break-words min-w-0">{r.name}</strong>
              <span className={'rounded-full px-2 py-1 text-xs font-medium '+(r.connected?'bg-emerald-50 text-emerald-800':'bg-slate-100 text-slate-700')}>{status(r,info.complete)}</span>
            </div>
            <p className="text-xs text-slate-600 mt-1">{r.invited?'Invited':'Withdrawn'}{r.waiting?' · Entered waiting room':''}{r.live?' · Joined live':''} · {r.bids} {r.bids===1?'bid':'bids'}</p>
            {info.admin&&<details className="mt-2 text-xs text-slate-700">
              <summary className="cursor-pointer font-medium text-blue-700">Connection history</summary>
              <div className="mt-2 rounded-lg bg-slate-50 p-3 space-y-1 break-words">
                <p>Bidder ID · {r.vendor}</p>
                <p>First entry · {time(r.first)}</p>
                <p>First live · {time(r.firstLive)}</p>
                <p>Last seen · {time(r.last)}</p>
                <p>{r.reconnects} {r.reconnects===1?'reconnect':'reconnects'} · {Math.floor((r.duration??0)/1000)} seconds observed</p>
                {r.history?.map((t,j)=><p key={j}>{time(t.entered)} → {t.departed?time(t.departed):'ongoing'} {t.interrupted?'(last observation)':''}</p>)}
                {r.lots?.map(l=><p key={l.lot_number}>Lot {l.lot_number} · {l.product_name} · {l.total} {l.total===1?'bid':'bids'}</p>)}
              </div>
            </details>}
          </li>)}
        </ul>
      </div>
      {!!info.ranking?.length&&<details open className="min-w-0">
        <summary className="font-semibold cursor-pointer mb-2">Best bids by lot</summary>
        <div className="overflow-auto rounded-xl border border-slate-200 max-h-80">
          <table aria-label="Best bids by lot" className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-600"><tr>
              <th className="p-3">Lot</th><th className="p-3">Rank</th><th className="p-3">Bidder</th><th className="p-3 text-right">Best bid</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {info.ranking.map(r=><tr key={r.lot_id+'-'+r.rank}>
                <th scope="row" className="p-3 font-medium">{r.product_name}<span className="block text-slate-500 font-normal break-all">{r.lot_id}</span></th>
                <td className="p-3"><span className={'rounded-md px-2 py-1 font-bold '+(r.rank===1?'bg-emerald-50 text-emerald-800':'bg-slate-100 text-slate-700')}>{info.auction_type==='forward'?'H':'L'}{r.rank}</span></td>
                <td className="p-3">{r.company_name}</td>
                <td className="p-3 text-right font-bold tabular-nums">₹{r.amount.toLocaleString('en-IN')}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </details>}
    </div>}
  </section>
}
