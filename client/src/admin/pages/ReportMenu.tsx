import {useEffect, useId, useRef, useState} from 'react';

type Supplier = {id:string; name:string};

function VendorReports({base,cancelled}:{base:string;cancelled:boolean}) {
  const [rows,setRows]=useState<Supplier[]|null>(null);
  const [error,setError]=useState(false);
  const [attempt,retry]=useState(0);
  const [query,setQuery]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);
    fetch(base+'/vendor-reports',{signal:controller.signal,cache:'no-store'})
      .then(async res=>{
        if(!res.ok) throw Error();
        const data=await res.json();
        if(!Array.isArray(data)) throw Error();
        if(!controller.signal.aborted) setRows(data);
      }).catch(()=>{if(!controller.signal.aborted) setError(true);});
    return ()=>controller.abort();
  },[base,attempt]);
  const matches=rows?.filter(v=>(v.name+' '+v.id).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="px-2 pb-2">
    <input type="search" autoFocus placeholder="Search bidder name or ID" aria-label="Search bidders"
      className="w-full rounded-lg border border-slate-300 p-2 text-sm" value={query} onChange={e=>setQuery(e.target.value)}/>
    {error?<p role="alert" className="py-3">Could not load bidders. <button type="button" className="text-blue-700 underline" onClick={()=>retry(n=>n+1)}>Retry</button></p>
      :!matches?<p role="status" className="py-3">Loading bidders…</p>
      :!matches.length?<p role="status" className="py-3">{rows?.length?'No matching bidders.':'No eligible bidders for this auction.'}</p>
      :<ul className="mt-2 max-h-56 overflow-y-auto overscroll-contain divide-y divide-slate-100">
        {matches.map(v=><li key={v.id}>
          <a download href={base+'/vendor-reports/'+encodeURIComponent(v.id)}
            className="flex items-center gap-3 justify-between rounded-lg p-2 hover:bg-blue-50 focus:bg-blue-50">
            <span className="min-w-0 break-words font-semibold">{v.name}<span className="block text-xs text-slate-600 font-normal">{v.id}</span></span>
            <span className="text-blue-700 font-semibold shrink-0">{cancelled?'Notice':'Certificate'} ↓</span>
          </a>
        </li>)}
      </ul>}
  </div>;
}

export function ReportMenu({id,cancelled}:{id:string;cancelled:boolean}) {
  const key=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded]=useState(false);
  const base='/api/admin/auctions/'+encodeURIComponent(id);
  const item='block w-full text-left rounded-lg hover:bg-blue-50 focus:bg-blue-50 p-3 font-semibold';
  return <>
    <button ref={trigger} type="button" popoverTarget={key}
      className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-semibold text-slate-800 hover:bg-slate-100">
      Download PDF <span aria-hidden="true">▾</span>
    </button>
    <div id={key} popover="auto" aria-label={'Reports for '+id}
      className="fixed m-0 rounded-xl border border-slate-200 bg-white text-slate-900 text-sm text-left shadow-xl p-2 overflow-y-auto"
      style={{width:'min(22rem, 94vw)',inset:'auto'}}
      onBeforeToggle={event=>{
        if(event.newState==='closed'){setExpanded(false);return;}
        const rect=trigger.current!.getBoundingClientRect();
        const top=rect.top>innerHeight-rect.bottom;
        const style=event.currentTarget.style;
        style.left=Math.max(8,Math.min(rect.right,innerWidth-8)-Math.min(352,innerWidth*.94))+'px';
        style.top=top?'auto':rect.bottom+5+'px';
        style.bottom=top?innerHeight-rect.top+5+'px':'auto';
        style.maxHeight=Math.max(110,(top?rect.top:innerHeight-rect.bottom)-14)+'px';
      }}>
      <div className="px-3 py-2 text-xs break-words text-slate-600">Auction · {id}</div>
      <a className={item} download href={base+(cancelled?'/cancellation.pdf':'/pdf')}>
        {cancelled?'Auction cancellation notice':'Complete auction report'}
      </a>
      <button type="button" className={item} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        Bidder reports <span aria-hidden="true" className="float-right">{expanded?'−':'+'}</span>
      </button>
      {expanded&&<VendorReports key={id} base={base} cancelled={cancelled}/>}
    </div>
  </>;
}
