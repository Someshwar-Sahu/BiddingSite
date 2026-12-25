import React,{useState} from 'react';
import {tenderTimeLabel} from '../../types/tender-schedule';

type Period={source:string;started:string;recovered?:string};
export type AccessState={enabled:boolean;active:Period[];history:Period[]};

export function AccessPanel({state,refresh}:{state:AccessState;refresh:()=>void}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const manual=state.active.some(p=>p.source==='manual');
  const change=async()=>{
    setBusy(true);setError(false);
    try {
      const r=await fetch('/api/admin/access-interruption',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({interrupted:!manual})});
      if(!r.ok) throw Error();
      refresh();
    }catch {setError(true);}finally{setBusy(false);}
  };
  return <section className="rounded-xl border bg-white p-3 text-sm">
    {state.active.length>0 && <p role="alert" className="mb-2 rounded-lg bg-amber-100 p-3 text-amber-950">
      Possible interruption of public access. Deadlines continue. Check access and extend or cancel if appropriate.
    </p>}
    <details>
      <summary className="cursor-pointer font-semibold">Public access · {state.active.length?'Check required':state.enabled?'Monitoring near start and during bidding':'Manual reporting'}</summary>
      <p className="my-2">Report a site-wide problem here. A single bidder disconnect does not establish an outage. Times reflect observations only.</p>
      <button className="rounded-lg border px-3 py-2 font-semibold text-blue-800" type="button" disabled={busy} onClick={change}>{manual?'Mark reported interruption resolved':'Report interruption'}</button>
      {error && <p role="alert">Could not save the report. Check your connection and retry.</p>}
      {state.history.map(row=><p key={row.source+row.started} className="mt-2">{row.source==='manual'?'Admin report':'Public address check'} · {tenderTimeLabel(row.started)} → {row.recovered?tenderTimeLabel(row.recovered):'Ongoing'}</p>)}
    </details>
  </section>;
}
