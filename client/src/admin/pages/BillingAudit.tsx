import {useCallback,useState} from 'react';
import {AmendmentDialog} from '../../components/AmendmentDetails';
import {SearchInput} from '../../components/SearchInput';
import {SearchableSelect,type SearchOption} from '../../components/SearchableSelect';
import {tenderTimeLabel} from '../../types/tender-schedule';
import {billingField,FormMessage,settingsUrl,useSettings} from './BillingSettingsControls';
import {CompanyPicker,secondary,type Company} from './CompanyPeople';

type AuditEntry={id:number;label:string;actor:string;actor_id:string;company:string|null;organization_id:string|null;recorded_at:string;
  revision:number|null;previous_revision:number|null};
type AuditDetail=AuditEntry & {reason:string|null;hasPrevious:boolean;changes:{label:string;previous:string|null;current:string|null;previousRecorded:boolean}[]};
type FilterOptions={actions:SearchOption[];actors:{id:string;primaryName:string;email:string}[]};

function AuditDetails({id,onClose}:{id:number;onClose:()=>void}) {
  const {data,error,loading,reload}=useSettings<AuditDetail>(settingsUrl+'/history/'+id);
  return <AmendmentDialog title={data?.label??'Audit event details'} onClose={onClose}>
    {loading && <p role="status">Loading event details…</p>}
    {error && <><FormMessage error={error}/><button type="button" className={secondary} onClick={reload}>Retry</button></>}
    {data && <>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className="font-semibold">Actor</dt><dd>{data.actor} <span className="break-all text-xs text-slate-600">({data.actor_id})</span></dd></div>
        <div><dt className="font-semibold">Date and time</dt><dd>{tenderTimeLabel(data.recorded_at)}</dd></div>
        <div><dt className="font-semibold">Affected company or configuration</dt>
          <dd>{data.company??'NexTrade settings'}{data.organization_id && <span className="block break-all text-xs text-slate-600">{data.organization_id}</span>}</dd></div>
        <div><dt className="font-semibold">Version</dt><dd>
          {data.revision?(`Previous: ${data.previous_revision??'Not recorded'} · Resulting: ${data.revision}`):'No settings version for this event'}
        </dd></div>
      </dl>
      {data.reason && <div className="rounded-lg bg-slate-50 p-3"><h3 className="font-semibold">Reason</h3><p className="break-words">{data.reason}</p></div>}
      <section aria-label="Changed fields" className="space-y-2">
        <h3 className="font-semibold">Changed fields</h3>
        {!data.changes.length && <p className="text-sm text-slate-600">No field-level comparison was recorded for this event.</p>}
        {data.changes.length>0 && !data.hasPrevious && <p className="text-sm text-slate-600">Previous values were not recorded for this version.</p>}
        <ul className="divide-y divide-slate-200">{data.changes.map(change=><li className="py-2" key={change.label}>
          <p className="font-semibold">{change.label}</p>
          <dl className="mt-1 grid gap-2 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-semibold text-slate-600">Previous</dt>
              <dd className="whitespace-pre-line break-words">{change.previous??(change.previousRecorded?'Unset':'Previous value not recorded')}</dd></div>
            <div><dt className="text-xs font-semibold text-slate-600">Resulting</dt>
              <dd className="whitespace-pre-line break-words">{change.current??'Unset'}</dd></div>
          </dl>
        </li>)}</ul>
      </section>
    </>}
  </AmendmentDialog>;
}

export function SettingsHistory({kind,organizationId}:{kind?:string;organizationId?:string}) {
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<number|null>(null);
  const [search,setSearch]=useState('');
  const [q,setQuery]=useState('');
  const [action,setAction]=useState('');
  const [company,setCompany]=useState('');
  const [actor,setActor]=useState('');
  const [from,setFrom]=useState('');
  const [to,setTo]=useState('');
  const runSearch=useCallback((value:string)=>{setPage(1);setQuery(value.trim());},[]);
  const main=!kind;
  const filterOptions=useSettings<FilterOptions>(main?settingsUrl+'/history/filters':'');
  const companies=useSettings<Company[]>(main?'/api/admin/companies':'');
  const params=new URLSearchParams({page:String(page)});
  for (const [name,value] of Object.entries({kind:kind??action,organizationId:organizationId??company,actorId:actor,q,from,to})) {
    if (value) params.set(name,value);
  }
  const {data,error,loading,reload}=useSettings<{entries:AuditEntry[];total:number;pageSize:number}>(settingsUrl+'/history?'+params);
  const last=data?Math.max(1,Math.ceil(data.total/data.pageSize)):page;
  function filter(change:(value:string)=>void,value:string) {setPage(1);change(value);}
  return <section className="mt-4 space-y-3" aria-label={kind==='bank'?'Bank configuration history':kind==='contacts'?'Billing-contact history':'Billing settings audit history'}>
    {main && <div className="grid gap-3 rounded-xl border border-slate-200 p-3 md:grid-cols-2 lg:grid-cols-3">
      <div><p className="mb-1 text-sm font-semibold">Search history</p>
        <SearchInput value={search} onChange={setSearch} onSearch={runSearch} label="Search audit history" placeholder="Action, company, actor or version"/>
      </div>
      <SearchableSelect label="Audit action" value={action} onChange={value=>filter(setAction,value)} options={filterOptions.data?.actions??[]}
        placeholder="All actions" loading={filterOptions.loading}/>
      <SearchableSelect label="Audit actor" value={actor} onChange={value=>filter(setActor,value)}
        options={filterOptions.data?.actors.map(item=>({id:item.id,primary:item.primaryName,secondary:item.email}))??[]}
        placeholder="All actors" loading={filterOptions.loading}/>
      <CompanyPicker label="Audit company" value={company} onChange={value=>filter(setCompany,value)}
        directory={{companies:companies.data??[],suggestions:[]}} disabled={companies.loading}/>
      <label className="block text-sm font-semibold">From date (IST)<input className={billingField} type="date" value={from} onChange={event=>filter(setFrom,event.target.value)}/></label>
      <label className="block text-sm font-semibold">Through date (IST)<input className={billingField} type="date" value={to} onChange={event=>filter(setTo,event.target.value)}/></label>
      {(companies.error||filterOptions.error) && <div className="md:col-span-2"><FormMessage error={companies.error||filterOptions.error}/>
        <button type="button" className={secondary} onClick={()=>{companies.reload();filterOptions.reload();}}>Retry filters</button></div>}
    </div>}
    {loading && <p role="status">Loading history…</p>}
    {error && <><FormMessage error={error}/><button className={secondary} type="button" onClick={reload}>Retry</button></>}
    {data && <p className="text-sm text-slate-600" aria-live="polite">{data.total} {data.total===1?'event':'events'}</p>}
    {data?.entries.length===0 && <p>No audit events match these filters.</p>}
    {data && data.entries.length>0 && <div tabIndex={0} aria-label="Scrollable audit table" className="overflow-x-auto rounded-xl border border-slate-200">
      <table className="w-full min-w-[42rem] table-auto text-left text-sm">
        <thead className="bg-slate-50 text-xs text-slate-700"><tr>
          {['Action','Company or configuration','Actor','Date and time','Version','Details'].map(label=><th scope="col" className="px-3 py-2" key={label}>{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-200">{data.entries.map(entry=><tr key={entry.id}>
          <td className="px-3 py-2 font-semibold">{entry.label}</td>
          <td className="px-3 py-2">{entry.company??'NexTrade settings'}</td>
          <td className="px-3 py-2">{entry.actor}</td>
          <td className="px-3 py-2">{tenderTimeLabel(entry.recorded_at)}</td>
          <td className="px-3 py-2">{entry.revision??'—'}</td>
          <td className="px-3 py-2"><button type="button" className="whitespace-nowrap font-semibold text-blue-800 underline"
            onClick={()=>setSelected(entry.id)}>View details</button></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <nav aria-label="Billing history pagination" className="flex flex-wrap items-center justify-between gap-2">
      <button className={secondary} type="button" disabled={page<=1||loading} onClick={()=>setPage(page-1)}>Previous</button>
      <span aria-live="polite">{data?`Page ${page} of ${last}`:`Page ${page}`}</span>
      <button className={secondary} type="button" disabled={!data||page>=last} onClick={()=>setPage(page+1)}>Next</button>
    </nav>
    {selected!==null && <AuditDetails id={selected} onClose={()=>setSelected(null)}/>}
  </section>;
}
