import {ReportMenu} from './ReportMenu';
import {useEffect,useState} from 'react';
import {AuctionBadge,AuctionTypeSelect,type TypeFilter} from '../../components/AuctionType';
import {SearchInput,searchField} from '../../components/SearchInput';

const endpoint='/api/admin/register';
const panel='rounded-2xl border border-slate-200 bg-white p-5 space-y-4';
const button='inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50';
const primary='inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50';
const choices={
  status:['scheduled','live','extended','ended','cancelled'],
  attendance:['Present','None recorded','Unknown'],
  result:['Open','Reserve met','Reserve not met','Mixed','No bids','Cancelled'],
  assessment:['Pending review','Successful','Unsuccessful'],
  payment:['Awaiting completion','Unassessed','No charge','Unpaid','Partial','Paid']
};
const money=(s:string)=>s?'₹'+BigInt(s.split('.')[0]).toLocaleString('en-IN')+'.'+s.split('.')[1]:'—';
const badge=(s:string)=> <span className={'inline-block rounded-full px-2.5 py-1 text-xs font-bold '+(
  s==='Paid'?'bg-emerald-100 text-emerald-900':s==='Unpaid'?'bg-rose-100 text-rose-900':s==='Partial'?'bg-amber-100 text-amber-900':'bg-slate-100 text-slate-700')}>{s}</span>;
async function request(url:string,body?:object){
  const response=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  if(!response.headers.get('content-type')?.includes('application/json')) throw Error('Unable to load the register. Check your session.');
  const data=await response.json();
  if(!response.ok) throw Error(data.error||'Unable to load the register.');
  return data;
}
type Entry={version:number;assessment:string;fee:string;received:string;outstanding:string;payment:string;remarks:string};
type Row=Entry & {auction_type:'forward'|'reverse';id:string;title:string;company:string;org:string;responsible:string;scheduled:string;original:string;started:string;plannedEnd:string;deadline:string;
  tender:string;category:string;status:string;result:string;invited:number;present:number;complete:number;lots:number;bids:number};
type List={rows:Row[];companies:string[][];employees:string[][];total:number;pages:number;page:number;fee:string;received:string;outstanding:string};

const labelStyle='grid min-w-0 gap-1.5 text-xs font-semibold text-slate-600';
const field=searchField+' px-3 font-normal';
const rowLayout='gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.25fr)_repeat(3,minmax(0,1fr))_6rem] lg:items-center';
const statusColour:Record<string,string>={
  live:'bg-emerald-100 text-emerald-800',extended:'bg-amber-100 text-amber-900',
  scheduled:'bg-blue-100 text-blue-800',cancelled:'bg-red-100 text-red-800'
};
function statusTag(status:string){
  return <span className={'rounded-md px-2 py-1 text-xs font-semibold capitalize '+(statusColour[status]||'bg-slate-100 text-slate-700')}>{status==='ended'?'Concluded':status}</span>;
}
export function AuctionRegister(){
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [list,setList]=useState<List>(),[selected,select]=useState<Row>();
  const [error,setError]=useState(''),[busy,setBusy]=useState(true),[refresh,reload]=useState(0);
  const [expanded,toggle]=useState(false);
  const more=Object.keys(filters).filter(k=>!['page','org','search','payment'].includes(k)&&filters[k]);
  const active=Object.keys(filters).some(k=>k!=='page'&&filters[k]);
  const params=new URLSearchParams(filters).toString();
  useEffect(()=>{
    let active=true;
    setBusy(true);setError('');
    const timer=setTimeout(()=>request(endpoint+'?'+params).then(data=>{if(active)setList(data);})
      .catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setBusy(false);}),180);
    return ()=>{active=false;clearTimeout(timer);};
  },[params,refresh]);
  function change(key:string,value:string){
    setFilters({...filters,page:'1',...(key==='org'?{employee:''}:{}),[key]:value});
  }
  if(selected) return <RecordView row={selected} back={()=>{select(undefined);reload(n=>n+1);}}/>;
  function dropdown(k:keyof typeof choices){
    return <label key={k} className={labelStyle}>{k==='status'?'Auction status':k[0].toUpperCase()+k.slice(1)}
      <select className={field} value={filters[k]||''} onChange={e=>change(k,e.target.value)}>
        <option value="">All</option>{choices[k].map(v=><option key={v}>{v}</option>)}</select></label>;
  }
  function people(k:'org'|'employee'){
    return <label className={labelStyle}>{k==='org'?'Company':'Responsible employee'}
      <select className={field} value={filters[k]||''} onChange={e=>change(k,e.target.value)}>
        <option value="">All</option>{(k==='org'?list?.companies:list?.employees)?.map(([id,name])=><option key={id} value={id}>{name} · {id}</option>)}
      </select></label>;
  }
  return <div className="space-y-4 text-sm text-slate-900">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold tracking-tight">Auction Register</h1>
        <p className="text-slate-600">Admin only · Record payments collected outside NexTrade.</p></div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        {list?.total&&!busy&&!error?<a className={primary} href={endpoint+'?'+params+'&export=xlsx'}>
          <svg aria-hidden="true" className="mr-2 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></svg>
          Export filtered Excel</a>:<button disabled className={primary}>Export filtered Excel</button>}
        <small className="text-slate-600">Includes private remarks</small>
      </div>
    </header>
    <section className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 lg:grid-cols-4" aria-label="Filtered totals" aria-busy={busy}>
      {[['Matching auctions',list?.total],['Service fees',list?.fee],['Received',list?.received],['Outstanding',list?.outstanding]].map(([label,value],i)=>
        <div key={i} className={'min-w-0 break-words p-4 '+(i===3?'bg-blue-50':'bg-white')}>
          <p className="mb-1 text-xs font-semibold text-slate-600">{label}</p>
          <strong className={'text-lg tabular-nums sm:text-xl '+(i===3?'text-blue-800':i===2?'text-emerald-800':'')}>{busy||error||value==null?'—':typeof value==='string'?money(value):value}</strong>
        </div>)}
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1.25fr_1fr_auto] lg:items-end">
        <div className={labelStyle}>Search auctions<SearchInput label="Search auctions" placeholder="Reference, title, company, employee or tender" value={filters.search||''} onChange={s=>change('search',s)}/></div>
        {people('org')}{dropdown('payment')}
        <button className={button+' h-12'} aria-expanded={expanded} aria-controls="additional-filters" onClick={()=>toggle(!expanded)}>
          {expanded?'Hide filters':'More filters'}{more.length?' ('+more.length+')':''}<span className="ml-2" aria-hidden="true">{expanded?'▴':'▾'}</span></button>
      </div>
      <div id="additional-filters" hidden={!expanded}>
        <div className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className={labelStyle}>Auction type<AuctionTypeSelect value={(filters.auction_type||'') as TypeFilter} onChange={value=>change('auction_type',value)}/></div>
          {people('employee')}
          {['from','to'].map(k=><label className={labelStyle} key={k}>Scheduled {k} (IST)<input className={field} type="date" value={filters[k]||''} onChange={e=>change(k,e.target.value)}/></label>)}
          {dropdown('status')}{dropdown('attendance')}{dropdown('result')}{dropdown('assessment')}
        </div>
      </div>
      {active&&<div className="mt-3 flex flex-wrap items-center gap-2">
        {!expanded&&more.map(k=><button key={k} className="rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-800" onClick={()=>change(k,'')}>{k==='auction_type'?'Auction type':k} · {k==='auction_type'?(filters[k]==='forward'?'Sale':'Purchase'):filters[k]} ×</button>)}
        <button className="text-xs font-semibold text-blue-700 hover:underline" onClick={()=>setFilters({})}>Clear filters</button>
      </div>}
    </section>
    {error?<p role="alert">{error} <button className={button} onClick={()=>reload(n=>n+1)}>Retry</button></p>:busy||!list?<p role="status">Loading register…</p>:<>
      <p className="text-xs text-slate-600">Totals cover all matching pages and exclude blank fees.</p>
      {!list.total?<p className={panel}>No matching auctions.</p>:<section className="divide-y overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className={rowLayout+' hidden bg-slate-100 px-4 py-3 text-xs font-semibold text-slate-600 lg:grid'} aria-hidden="true">
          <span>Auction / Scheduled start</span><span>Result / Assessment</span>
          {['Fee','Received','Outstanding'].map(s=><span key={s} className="text-right">{s}</span>)}
        </div>
        {list.rows.map(r=><article key={r.id} className={rowLayout+' grid p-4 hover:bg-slate-50'}>
          <div className="min-w-0 break-words">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{r.id}{statusTag(r.status)}</div>
            <h2 className="my-1 font-bold"><AuctionBadge type={r.auction_type}/>{r.title}</h2>
            <p className="text-xs text-slate-600">{r.company} · {r.responsible||'Unassigned'}<br/>{r.scheduled}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:block">
            <p className="font-medium">{r.result}</p><p className="text-xs text-slate-600 lg:mt-1">{r.assessment}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 lg:contents">
            {[r.fee,r.received,r.outstanding].map((value,i)=><div key={i} className="min-w-0 break-words tabular-nums lg:text-right">
              <div className="text-xs text-slate-600 lg:sr-only">{['Fee','Received','Outstanding'][i]}</div>
              <div className={i===2?'font-bold':''}>{money(value)}</div>
              {i===2&&<div className="mt-1">{badge(r.payment)}</div>}
            </div>)}
          </div>
          <button className={button} onClick={()=>{select(r);window.scrollTo(0,0);}}>Review</button>
        </article>)}
      </section>}
      {list.pages>1&&<div className="flex items-center justify-center gap-4">
        <button className={button} disabled={list.page===1} onClick={()=>change('page',String(list.page-1))}>Previous</button>
        {list.page} of {list.pages}
        <button className={button} disabled={list.page===list.pages} onClick={()=>change('page',String(list.page+1))}>Next</button></div>}
    </>}
  </div>;
}

function snapshot(v:Entry){
  return <span className="whitespace-pre-wrap break-words">{v.assessment} · {v.payment} · Fee {money(v.fee)} · Received {money(v.received)} · Outstanding {money(v.outstanding)}{v.remarks&&' · '+v.remarks}</span>;
}
function facts(title:string,rows:Record<string,unknown>[]){
  return <details key={title} className="border-t py-3"><summary className="cursor-pointer font-semibold">{title} ({rows.length})</summary>
    {rows.map((row,i)=><dl key={i} className="mt-3 flex flex-wrap gap-4 rounded-xl bg-slate-50 p-3">
      {Object.entries(row).map(([key,v])=>{
        if(v==null)return null;
        const date=typeof v==='string'&&/^\d{4}-\d\d-\d\d[ T]\d\d:/.test(v)&&/(_at|_start|_end)$/.test(key);
        return <div key={key} className="min-w-0 break-words"><dt className="text-xs capitalize text-slate-600">{key.replace(/_/g,' ')}</dt>
          <dd>{date?new Date(v.includes('T')?v:v.replace(' ','T')+'Z').toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':
            key==='is_revoked'?(v?'Yes':'No'):String(v)}</dd></div>;
      })}
    </dl>)}
  </details>;
}
function preview(entry:Entry){
  const parse=(s:string)=>/^\d{1,14}(?:\.\d{1,2})?$/.test(s)?BigInt(s.split('.')[0]+(s.split('.')[1]||'').padEnd(2,'0')):null;
  const fee=parse(entry.fee),paid=parse(entry.received);
  if(paid===null||paid>9007199254740991n||(entry.fee!==''&&(fee===null||fee>9007199254740991n)))
    return {error:'Enter a valid amount with up to two decimal places.'};
  if(paid>(fee??0n))return {error:'Received cannot exceed the service fee.'};
  if(fee===null)return {payment:'Unassessed',outstanding:''};
  const due=fee-paid;
  return {payment:fee===0n?'No charge':due===0n?'Paid':paid===0n?'Unpaid':'Partial',
    outstanding:String(due/100n)+'.'+String(due%100n).padStart(2,'0')};
}
function RecordView({row:r,back}:{row:Row;back:()=>void}){
  const [data,setData]=useState<any>(),[draft,setDraft]=useState<Entry>(),[error,setError]=useState(''),[saved,setSaved]=useState(false),[busy,setBusy]=useState(false);
  const [override,setOverride]=useState(false),[reason,setReason]=useState('');
  function resetOverride(){setOverride(false);setReason('');}
  const url=endpoint+'/'+encodeURIComponent(r.id);
  async function load(){
    setBusy(true);setError('');
    try{const d=await request(url);setData(d);setDraft(d.current);resetOverride();}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{void load();},[url]);
  const cancelled=data?.status==='cancelled';
  const waiting=!cancelled&&data?.status!=='ended';
  const exception=cancelled||draft?.assessment==='Unsuccessful';
  const dirty=JSON.stringify(draft)!==JSON.stringify(data?.current)||!!reason.trim();
  const needsReason=exception&&Number(draft?.fee)>0;
  function changeAssessment(assessment:string){
    if(!draft)return;
    resetOverride();
    const next={...draft,assessment};
    if(!cancelled){
      if(assessment==='Unsuccessful'&&Number(draft.received)===0)next.fee='0.00';
      else if(draft.assessment==='Unsuccessful'&&Number(draft.received)===0)
        next.fee=data.current.assessment==='Unsuccessful'?'':data.current.fee;
    }
    setDraft(next);
  }
  const discard=()=>!dirty||window.confirm('Discard unsaved changes?');
  async function save(){
    if(!draft||busy||waiting||(needsReason&&(!override||!reason.trim())))return;
    const {version,fee,received,assessment,remarks}=draft;
    setBusy(true);setError('');setSaved(false);
    try{await request(url,{version,fee:exception&&!fee?'0':fee,received,assessment,remarks,override,overrideReason:reason});setSaved(true);await load();}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const summary=draft&&preview(exception&&!draft.fee?{...draft,fee:'0'}:draft);
  return <div className="space-y-4 text-sm text-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
    <button className={button} disabled={busy} onClick={()=>{if(discard())back();}}>← Back to register</button>
      {(r.status==='ended'||r.status==='cancelled')&&<ReportMenu id={r.id} cancelled={r.status==='cancelled'}/>}
    </div>
    <header className="flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1 break-words">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">{r.id}{statusTag(r.status)}{r.status!=='cancelled'&&r.result}</div>
        <h1 className="my-1 text-2xl font-bold tracking-tight"><AuctionBadge type={r.auction_type}/>{r.title}</h1>
        <p className="text-slate-600">{r.company} ({r.org}) · {r.responsible||'Unassigned'} · {r.category} · {r.tender||'No linked tender'}</p>
      </div>
    </header>
    {error&&<p role="alert" className="text-red-700">{error} <button className={button} disabled={busy} onClick={()=>{if(discard())void load();}}>Reload record</button></p>}
    {busy&&<p role="status">Updating record…</p>}
    {data&&draft&&<>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {waiting?<section className={panel}>
        <h2 className="text-lg font-bold">Awaiting completion</h2>
        <p>Review the fee once the auction concludes or is cancelled.</p>
        {data.current.version>0&&<div>Previous record · {snapshot(data.current)}</div>}
        <button className={button} onClick={()=>void load()} disabled={busy}>Refresh status</button>
      </section>:<form className={panel} onSubmit={e=>{e.preventDefault();void save();}} onChange={()=>setSaved(false)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Private billing record</h2>
          <span className="text-xs font-semibold text-slate-600">Admin only</span>
        </div>
        <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <label className={labelStyle+' sm:col-span-2'}>Assessment<select className={field} value={draft.assessment} onChange={e=>changeAssessment(e.target.value)}>
            {choices.assessment.map(s=><option key={s}>{s}</option>)}</select></label>
          {exception&&<div className="space-y-2 rounded-xl bg-amber-50 p-4 text-amber-950 sm:col-span-2">
            <p>{cancelled?'Cancelled':'Unsuccessful'} auctions default to no charge. {needsReason&&'The recorded amounts are retained.'}</p>
            {!override?<button type="button" className={button} onClick={()=>{setOverride(true);setSaved(false);}}>Override billing</button>:
              <label className={labelStyle}>Override reason<input className={field} maxLength={500} required={needsReason}
                value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why does a fee apply?"/></label>}
          </div>}
          {(!exception||override)&&<>
          {(['fee','received'] as const).map(k=><label key={k} className={labelStyle}>{k==='fee'?'Service fee (₹)':'Total received (₹)'}
            <input className={field+' tabular-nums'} placeholder={k==='fee'?'Unassessed':'0.00'} inputMode="decimal" required={k==='received'} value={draft[k]} onChange={e=>setDraft({...draft,[k]:e.target.value})}/>
          </label>)}
          <p className="text-xs text-slate-600 sm:col-span-2">{exception?'Enter the agreed exception fee.':'Blank fee = unassessed. Enter 0 for no charge.'} Use the total received so far.</p>
          </>}
          {exception&&!override&&needsReason&&<p className="sm:col-span-2">Fee {money(data.current.fee)} · Received {money(data.current.received)}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-blue-50 p-4 sm:col-span-2" aria-live="polite">
            {summary?.error?<p className="text-red-800">{summary.error}</p>:<>
              <div><p className="mb-1 text-xs font-semibold text-slate-600">{dirty?'Preview · unsaved':'Payment status'}</p>{badge(summary?.payment||'Unassessed')}</div>
              <div className="min-w-0 break-words text-right"><p className="text-xs font-semibold text-slate-600">Outstanding</p><strong className="text-xl tabular-nums text-blue-900">{money(summary?.outstanding||'')}</strong></div>
            </>}
          </div>
          <label className={labelStyle+' sm:col-span-2'}>Private remarks<textarea maxLength={2000} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm font-normal" rows={2} value={draft.remarks} onChange={e=>setDraft({...draft,remarks:e.target.value})}/></label>
        </fieldset>
        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <button disabled={busy||!dirty||!!summary?.error||(needsReason&&(!override||!reason.trim()))} className={primary}>Save record</button>
          {(dirty||override)&&<button type="button" className={button} disabled={busy} onClick={()=>{setDraft(data.current);resetOverride();setError('');}}>Discard changes</button>}
        {saved&&<p role="status" className="text-emerald-800">Record saved.</p>}
        </div>
        <p className="text-xs text-slate-600">Saving leaves auction results and access unchanged.</p>
      </form>}
      <aside className={panel}>
        <h2 className="font-bold">Auction details</h2>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{[['Original start',r.original],['Scheduled start',r.scheduled],['Scheduled end',r.plannedEnd],
        ['Actual start',r.started],['ended','cancelled'].includes(r.status)?['Closed',r.deadline]:['Current deadline',r.deadline],
        ['Attendance',r.present+' present · '+r.invited+' invited'+(r.complete?'':' · incomplete history')]].map(([k,v])=><div key={k}><dt className="text-xs font-semibold text-slate-500">{k}</dt><dd className="mt-0.5 font-medium">{v||'—'}</dd></div>)}</dl>
      </aside>
      </div>
      <section className={panel}><h2 className="font-bold">Change history ({data.history.length})</h2>
        {!data.history.length&&<p className="text-slate-600">Your first save will appear here.</p>}
        {data.history.map((h:any)=><details key={h.after.version} className="border-t pt-3">
          <summary className="cursor-pointer break-words font-semibold">Revision {h.after.version} · {h.recorded} · {h.actor}</summary>
          {h.reason&&<p className="mt-2 break-words">Override reason · {h.reason}</p>}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-lg bg-slate-50 p-3"><h3 className="mb-1 font-semibold">Before</h3>{snapshot(h.before)}</div>
            <div className="min-w-0 rounded-lg bg-blue-50 p-3"><h3 className="mb-1 font-semibold">After</h3>{snapshot(h.after)}</div>
          </div>
        </details>)}
      </section>
      <section className={panel}><h2 className="font-bold">Auction evidence</h2>
        {facts('Lots',data.lots)}{facts('Bids (₹)',data.bids)}{facts('Invitations',data.invites)}
        {facts('Bidder participation',data.attendance.rows.map((v:any)=>({bidder:v.name,present:v.present?'Yes':r.complete?'No':'Unknown',live:v.live?'Yes':r.complete?'No':'Unknown',bids:v.bids,reconnects:v.reconnects})))}
        {facts('Schedule and edits',data.schedule)}{facts('Amendments',data.amendments)}{facts('Deadline extensions',data.extensions)}{facts('Admin actions',data.actions)}{facts('Related auctions',data.repeats)}
      </section>
    </>}
  </div>;
}
