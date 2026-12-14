import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {tenderTimeLabel} from '../types/tender-schedule';
import {ConfirmModal} from './ConfirmModal';
import {AmendmentDialog} from './AmendmentDetails';
import {BillingAmountInput} from './BillingAmountInput';
import {SearchInput,searchField,searchLabel} from './SearchInput';
import {BillingHeading,BillingStatus,BillingTable,billingButton} from './BillingPresentation';

type Refund={id:string;company:string;organization_id:string;reference:string;quote_revision:number;obligation_id:string;auction_id:string|null;
  issue_id:string|null;ordinal:number|null;origin:string|null;status:string;cash_paise:number;tds_paise:number;requested_at:number;reason:string;
  bank_reference:string|null;transfer_date:string|null;refund_reference:string|null};
type Detail={row:Refund;canWithdraw:boolean;history:{id:number;status:string;occurred_at:number;reason:string;actor:string}[]};
const panel='space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-6';
const button='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
const primary='rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const field='block w-full rounded-lg border border-slate-300 px-3 py-2';
const statusLabels:Record<string,string>={requested:'Requested',approved:'Approved · transfer pending',processing:'Processing · transfer unconfirmed',
  completed:'Completed',rejected:'Rejected',withdrawn:'Withdrawn'};
const date=(instant:number)=>tenderTimeLabel(new Date(instant).toISOString());
const grouping=new Intl.NumberFormat('en-IN');
const money=(paise:number)=>{
  const value=BigInt(paise);
  return '₹'+grouping.format(value/100n)+'.'+String(value%100n).padStart(2,'0');
};

async function request<T>(url:string,body?:object,signal?:AbortSignal):Promise<T> {
  const response=await fetch(url,{signal,...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if (!response.ok) throw new Error((data.error||'Unable to load the refund record.')+
    (typeof data.lockedUntil==='number'?' Locked until '+date(data.lockedUntil)+'.':''));
  return data as T;
}

function useRecord<T>(url:string,enabled=true) {
  const [data,setData]=useState<T|null>(null),[error,setError]=useState(''),[version,setVersion]=useState(0);
  useEffect(()=>{
    if (!enabled) return;
    const controller=new AbortController();
    setError('');setData(null);
    request<T>(url,undefined,controller.signal).then(value=>{if (!controller.signal.aborted) setData(value);})
      .catch(error=>{if (!controller.signal.aborted) setError(error.message);});
    return ()=>controller.abort();
  },[url,version,enabled]);
  return {data,error,reload:()=>setVersion(value=>value+1)};
}

export function RefundRequestForm({source,cash,onSuccess}:{source:{auctionId:string}|{issueId:string;ordinal:number};cash:number;onSuccess:(id:string)=>void}) {
  const [reason,setReason]=useState(''),[confirm,setConfirm]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const key=useRef<string|null>(null);
  async function submit() {
    if (busy) return;
    setBusy(true);setError('');
    const operationId=key.current??(key.current=crypto.randomUUID());
    try {
      const result=await request<{id:string}>('/api/customer/billing/refunds',{...source,reason,operationId});
      onSuccess(result.id);
    } catch(error) {
      setError(error instanceof Error?error.message:'Unable to request the refund.');
    } finally {setConfirm(false);setBusy(false);}
  }
  const entitlement='issueId' in source;
  return <form className="space-y-2" onSubmit={event=>{event.preventDefault();setConfirm(true);}}>
    <label className="block font-semibold">Refund reason<textarea className={field} required maxLength={500} value={reason}
      onChange={event=>{key.current=null;setReason(event.target.value);}}/></label>
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    <button className={button} disabled={busy} type="submit">{entitlement?'Request exceptional bank refund':'Request bank refund'}</button>
    <ConfirmModal isOpen={confirm} isLoading={busy} title="Request a bank refund?" confirmText="Submit refund request"
      message={money(cash)+' eligible cash. NexTrade Operations must review this request before any transfer. '+(entitlement?
        'This token will be locked during review.':'This requests a bank refund in place of an Auction Pass, where applicable.')}
      onConfirm={()=>void submit()} onCancel={()=>setConfirm(false)}/>
  </form>;
}

export function RefundWorkspace({admin=false,queue=false}:{admin?:boolean;queue?:boolean}) {
  const [params]=useSearchParams();
  const {companyId}=useParams();
  const root='/'+(admin?'admin':'customer')+'/billing/refunds';
  const focused=params.get('refund');
  if (focused) return <RefundDetail key={focused} id={focused} root={root} admin={admin}/>;
  if (admin&&!queue&&!companyId) return <RefundCompanyDirectory root={root}/>;
  return <RefundDirectory key={root+String(queue)+companyId} root={root} admin={admin} companyId={companyId} queue={queue}/>;
}

type Company={id:string;name:string;email:string;pending:number;approved:number;processing:number;completed:number;rejected:number;withdrawn:number};
function RefundCompanyDirectory({root}:{root:string}) {
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(0);
  const onSearch=useCallback((value:string)=>{setQuery(value.trim());setPage(0);},[]);
  const result=useRecord<{rows:Company[];more:boolean}>('/api'+root+'/companies?'+new URLSearchParams({q:query,page:String(page)}));
  return <section className={panel}>
    <BillingHeading title="Refunds" description="Review refund activity by company or open the cross-company queue."
      actions={<Link className={billingButton} to={root+'/pending'}>Review queue</Link>}/>
    <SearchInput showLabel label="Search companies" placeholder="Company name, ID or email" value={search} onChange={setSearch}
      onSearch={onSearch}/>
    {result.error?<p role="alert">{result.error} <button className={button} onClick={result.reload}>Retry</button></p>:
      !result.data?<p role="status">Loading companies…</p>:!result.data.rows.length?<p>No companies match this search.</p>:
      <BillingTable label="Company refunds" columns={['Company',...['Requested','Approved','Processing','Completed','Rejected','Withdrawn'].map(label=>({label,numeric:true})),'Action']}>
        {result.data.rows.map(company=><tr key={company.id}>
          <td className="min-w-36"><strong>{company.name}</strong><p className="break-all text-xs text-slate-600">{company.id}</p><p className="break-all text-xs text-slate-600">{company.email}</p></td>
          {(['pending','approved','processing','completed','rejected','withdrawn'] as const).map(state=><td className="text-right tabular-nums" key={state}>{company[state]}</td>)}
          <td><Link className={billingButton} to={root+'/company/'+encodeURIComponent(company.id)}>Company refunds</Link></td>
        </tr>)}
      </BillingTable>}
    {(page>0||result.data?.more)&&<div className="flex gap-2"><button className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <button className={button} disabled={!result.data?.more} onClick={()=>setPage(page+1)}>Next</button></div>}
  </section>;
}

function RefundDirectory({root,admin,companyId,queue}:{root:string;admin:boolean;companyId?:string;queue:boolean}) {
  const [params,setParams]=useSearchParams();
  const status=params.get('status')??(queue?'open':'');
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[page,setPage]=useState(0);
  const onSearch=useCallback((value:string)=>{setQuery(value.trim());setPage(0);},[]);
  const result=useRecord<{rows:Refund[];more:boolean}>('/api'+root+'?'+new URLSearchParams({q:query,status,page:String(page),company:companyId??''}));
  const company=useRecord<{rows:Company[]}>('/api'+root+'/companies?'+new URLSearchParams({company:companyId??''}),Boolean(admin&&companyId));
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">
      {queue?'Refund review queue':company.data?.rows[0]?.name??(companyId?'Company refunds':'Refunds')}</h1>
      {admin&&<nav aria-label="Refund views" className="flex flex-wrap gap-2">
        <Link className={button} to={root}>Company directory</Link><Link className={button} to={root+'/pending'}>Review queue</Link>
      </nav>}</div>
    {companyId&&<p className="text-sm text-slate-600">{companyId}{company.data?.rows[0]?' · '+company.data.rows[0].email:''}</p>}
    <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <SearchInput showLabel label="Search refunds" placeholder="Company, quotation or transfer reference" value={search} onChange={setSearch} onSearch={onSearch}/>
      <label className="min-w-0"><span className={searchLabel}>Status</span><select className={searchField+' block px-3'} value={status} onChange={event=>{
        const next=new URLSearchParams(params);next.set('status',event.target.value);setParams(next);setPage(0);
      }}>
        <option value="">All statuses</option><option value="open">Open requests</option>
        {Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {result.error?<p role="alert">{result.error} <button className={button} onClick={result.reload}>Retry</button></p>:
      !result.data?<p role="status">Loading refunds…</p>:!result.data.rows.length?<p>No refunds match this view.</p>:
      <BillingTable label="Refund records" columns={['Reference','Status',{label:'Cash amount',numeric:true},'Requested','Action']}>
        {result.data.rows.map(row=><tr key={row.id}><td><strong>{row.refund_reference??row.reference}</strong><p className="text-xs text-slate-600">{row.company} · {row.reference}</p></td>
          <td><BillingStatus tone={row.status==='completed'?'success':row.status==='rejected'?'restricted':row.status==='withdrawn'?'neutral':'attention'}>{statusLabels[row.status]}</BillingStatus></td>
          <td className="whitespace-nowrap text-right tabular-nums">{money(row.cash_paise)}</td><td className="whitespace-nowrap">{date(row.requested_at)}</td>
          <td><div className="flex flex-wrap gap-2">{admin&&!companyId&&<Link className={billingButton} to={root+'/company/'+encodeURIComponent(row.organization_id)}>Company refunds</Link>}
            <Link className={billingButton} to={root+'?refund='+encodeURIComponent(row.id)}>View refund</Link></div></td></tr>)}
      </BillingTable>}
    {(page>0||result.data?.more)&&<div className="flex gap-2"><button className={button} disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
      <button className={button} disabled={!result.data?.more} onClick={()=>setPage(page+1)}>Next</button></div>}
  </section>;
}

function RefundDetail({id,root,admin}:{id:string;root:string;admin:boolean}) {
  const url='/api'+root+'/'+encodeURIComponent(id);
  const {data,error,reload}=useRecord<Detail>(url);
  const [action,setAction]=useState(''),[busy,setBusy]=useState(false),[failure,setFailure]=useState('');
  const [amount,setAmount]=useState('');
  const key=useRef<string|null>(null);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form=event.currentTarget,fields=new FormData(form);
    const pin=form.elements.namedItem('pin') as HTMLInputElement|null;
    if (pin) pin.value='';
    setBusy(true);setFailure('');
    const operationId=key.current??(key.current=crypto.randomUUID());
    try {
      await request(url+'/decision',{...Object.fromEntries(fields),status:action==='reconcile'?'rejected':action,
        confirmNoTransfer:action==='reconcile'&&fields.get('confirmNoTransfer')==='on',operationId});
      setAction('');key.current=null;reload();
    } catch(error) {setFailure(error instanceof Error?error.message:'Unable to update the refund.');}
    finally {setBusy(false);}
  }
  if (!data) return <section className={panel}>{error?<p role="alert">{error} <button className={button} onClick={reload}>Retry</button></p>:
    <p role="status">Loading refund…</p>}</section>;
  const {row}=data;
  const choices=admin?(row.status==='requested'?['approved','rejected']:row.status==='approved'?
    ['processing','completed','rejected']:row.status==='processing'?['completed','reconcile']:[]):data.canWithdraw?['withdrawn']:[];
  const actions:Record<string,string>={approved:'Approve request',rejected:'Reject request',processing:'Mark transfer processing',
    completed:'Confirm completed bank transfer',withdrawn:'Withdraw request',reconcile:'Resolve untransferred refund'};
  const realm=admin?'admin':'customer';
  return <section className={panel}>
    <div className="flex flex-wrap gap-2"><Link className={button} to={root}>Back to refunds</Link>
      {row.auction_id&&!admin&&<Link className={button} to={'/customer/auctions/'+encodeURIComponent(row.auction_id)}>Auction</Link>}
      <Link className={button} to={'/'+realm+'/billing/quotations?quote='+encodeURIComponent(row.obligation_id)+(row.origin==='purchase'?'&kind=token':'')}>Quotation</Link>
      {!admin&&row.issue_id&&<Link className={button} to={'/customer/billing/tokens?token='+encodeURIComponent(row.issue_id)+'&ordinal='+row.ordinal}>
        {row.origin==='cancellation'?'Auction Pass':'Auction token'}</Link>}
      <a className={button} href={url+'/document'}>{row.status==='completed'?'Download refund receipt':'Download status statement'}</a></div>
    <h1 className="text-2xl font-bold">Refund · {row.refund_reference??row.reference}</h1>
    <p className="font-semibold">{row.company} · {statusLabels[row.status]}</p>
    <p>{row.status==='completed'?'Cash refunded':'Eligible cash'} {money(row.cash_paise)} · Original verified TDS {money(row.tds_paise)}</p>
    {row.bank_reference&&<p>Outgoing bank reference {row.bank_reference} · {row.transfer_date} IST</p>}
    <h2 className="font-semibold">History</h2>
    <ol className="space-y-2">{data.history.map(item=><li className="rounded-lg bg-slate-50 p-3" key={item.id}>
      <strong>{statusLabels[item.status]}</strong> · {date(item.occurred_at)} · {item.actor}<p>{item.reason}</p>
      {['requested','approved','completed'].includes(item.status)&&<a className="text-sm font-semibold text-blue-800 underline"
        href={url+'/document?event='+item.id}>{item.status==='completed'?'Refund receipt':'Download '+item.status+' record'}</a>}</li>)}</ol>
    {choices.length>0&&<div className="flex flex-wrap gap-2">{choices.map(choice=><button type="button" key={choice} className={button}
      disabled={busy} onClick={()=>{setAction(choice);key.current=null;setFailure('');setAmount('');}}>{actions[choice]}</button>)}</div>}
    {action&&<AmendmentDialog title={actions[action]} onClose={()=>setAction('')} canClose={!busy}>
      <form key={action} onSubmit={submit} onChange={()=>{key.current=null;}} className="max-w-xl space-y-3">
      <p>{row.company} · {row.reference} · {money(row.cash_paise)}</p>
      {action==='approved'&&<p>Approval records eligibility. Make the transfer outside NexTrade.</p>}
      {action==='processing'&&<p>Use this while an outgoing transfer is underway or its result is uncertain. Withdrawal and rejection will be blocked.</p>}
      {action==='completed'&&<>
        <p>Confirm only after verifying the actual outgoing bank transfer. The receipt will become available.</p>
        <label className="block">Outgoing reference<input className={field} name="reference" required maxLength={64}/></label>
        <label className="block">Transfer date<input className={field} type="date" name="transferDate" required/></label>
        <label className="block">Actual transfer amount (INR)<BillingAmountInput className={field} name="amount" required
          value={amount} onValueChange={value=>{key.current=null;setAmount(value);}}/></label>
      </>}
      {action==='reconcile'&&<label className="flex items-start gap-2"><input className="mt-1" type="checkbox" name="confirmNoTransfer" required/>
        I verified against the bank that no transfer was made and that no transfer is still pending. This closes the request and releases its lock.</label>}
      {(action==='completed'||action==='reconcile')&&<>
        <label className="block">Admin Security PIN<input className={field} name="pin" required type="password" autoComplete="off" inputMode="numeric" minLength={6} maxLength={8}/></label>
        <Link to="/admin/settings/security" className="text-sm font-semibold text-blue-800 underline">Security PIN setup or reset</Link>
      </>}
      <label className="block">Reason or verification note<textarea className={field} name="reason" required maxLength={500}/></label>
      {failure&&<p role="alert" className="text-red-800">{failure}</p>}
      <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy} type="submit">{busy?'Saving…':action==='completed'?'Record verified transfer':'Confirm '+actions[action].toLowerCase()}</button>
        <button className={button} disabled={busy} type="button" onClick={()=>setAction('')}>Back</button></div>
      </form>
    </AmendmentDialog>}
  </section>;
}

type Cancellation={auction:{id:string;title:string;status:string;schedule:string};deadline:number|null;cutoff:number;canCancel:boolean;reason:string|null;
  token:boolean;arrangement:string;balance:{cashApplied:number;tdsApplied:number;outstanding:number;due:number}|null;
  outcome:{cancellation:{reason:string};state:string;eligibleCash:number;canRequestRefund:boolean;canChoosePass:boolean;
    refund?:{id:string;status:string};pass?:string}|null};
const outcomeLabels:Record<string,string>={reconciliation:'Payment under reconciliation',token_restored:'Original token restored',
  token_retained:'Token retained against the auction',retained:'Original financial obligation retained',pass_issued:'Auction Pass issued',
  refund_requested:'Refund record available',relief_available:'Choose an eligible relief option',released:'No remaining service charge'};

export function AdminCancellationFacts({auction,classification}:{auction:string;classification:string}) {
  const {data,error,reload}=useRecord<Cancellation>('/api/admin/auctions/'+encodeURIComponent(auction)+'/cancellation');
  if (error) return <p role="alert">{error} <button type="button" className={button} onClick={reload}>Retry</button></p>;
  if (!data) return <p role="status">Loading cancellation policy…</p>;
  return <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
    <p>{data.auction.status} · Scheduled start {tenderTimeLabel(data.auction.schedule)}</p>
    {data.deadline!==null&&<p>Buyer cancellation deadline {date(data.deadline)}</p>}
    <p>{data.arrangement}</p>
    {data.balance&&<p>Allocated cash {money(data.balance.cashApplied)} · Verified TDS {money(data.balance.tdsApplied)}
      {' · Outstanding '}{money(data.balance.outstanding)}</p>}
    <p>{classification==='platform_failure'?'Confirmed material service failure permits relief after reconciliation.':
      classification==='customer_fault'?'Existing financial obligations and token allocation are retained.':
      'The server rechecks the applicable cutoff and records the financial outcome. Pending payment submissions require reconciliation.'}</p>
  </div>;
}

export function CancellationPanel({auction,refresh,onChanged}:{auction:string;refresh:string;onChanged:()=>void}) {
  const url='/api/customer/auctions/'+encodeURIComponent(auction)+'/cancellation';
  const {data,error,reload}=useRecord<Cancellation>(url);
  const [reason,setReason]=useState(''),[action,setAction]=useState<'cancel'|'pass'|null>(null),[busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const key=useRef<string|null>(null);
  const snapshot=useRef(refresh);
  useEffect(()=>{if (snapshot.current!==refresh) {snapshot.current=refresh;reload();}},[refresh,reload]);
  async function submit() {
    if (busy) return;
    setBusy(true);setFailure('');
    const operationId=key.current??(key.current=crypto.randomUUID());
    try {
      await request(action==='pass'?url+'/pass':url,{reason,operationId});
      key.current=null;reload();onChanged();
    } catch(error) {setFailure(error instanceof Error?error.message:'Unable to record the decision.');}
    finally {setAction(null);setBusy(false);}
  }
  if (!data) return <section className={panel}>{error?<p role="alert">{error} <button className={button} onClick={reload}>Retry</button></p>:
    <p role="status">Loading cancellation policy…</p>}</section>;
  if (!data.outcome&&['ended','cancelled'].includes(data.auction.status)) return null;
  const outcome=data.outcome;
  const expected=data.token?'An eligible reserved token returns to your company.':
    data.balance?.cashApplied?'NexTrade will show the options supported by your verified payment after cancellation.':
    'Any pending submission must be reconciled before the financial outcome is final. No cash refund is issued without eligible verified cash.';
  return <section className={panel}>
    <h2 className="text-lg font-bold">Cancellation and relief</h2>
    {outcome?<><p className="font-semibold">{outcomeLabels[outcome.state]}</p><p>{outcome.cancellation.reason}</p>
      {outcome.refund&&<Link className={button} to={'/customer/billing/refunds?refund='+encodeURIComponent(outcome.refund.id)}>View refund</Link>}
      {outcome.pass&&<Link className={button} to={'/customer/billing/tokens?token='+encodeURIComponent(outcome.pass)+'&ordinal=1'}>View Auction Pass</Link>}
      {outcome.canChoosePass&&<button className={button} disabled={busy} type="button" onClick={()=>{key.current=null;setAction('pass');}}>Choose Auction Pass</button>}
      {outcome.canRequestRefund&&<RefundRequestForm source={{auctionId:auction}} cash={outcome.eligibleCash} onSuccess={reload}/>}
    </>:<>
      {data.deadline!==null&&<p>Self-service cancellation deadline <strong>{date(data.deadline)}</strong></p>}
      <p>{data.arrangement} · {data.cutoff} minute cancellation cutoff</p>
      {data.reason&&<p>{data.reason}</p>}
      {data.canCancel&&<form className="max-w-lg space-y-2" onSubmit={event=>{event.preventDefault();setAction('cancel');}}>
        <label className="block font-semibold">Cancellation reason<textarea className={field} required maxLength={1000} value={reason}
          onChange={event=>{key.current=null;setReason(event.target.value);}}/></label>
        <button className={button} disabled={busy} type="submit">Cancel auction</button>
      </form>}
    </>}
    {failure&&<p role="alert" className="text-red-800">{failure}</p>}
    <ConfirmModal isOpen={action!==null} isLoading={busy} variant={action==='cancel'?'danger':'primary'} onCancel={()=>setAction(null)}
      title={action==='pass'?'Choose an Auction Pass?':'Cancel '+auction+'?'}
      message={action==='pass'?'The pass covers one eligible auction and has no expiry. The direct bank refund option will close.':
        [auction+' · '+data.auction.status,'Start '+tenderTimeLabel(data.auction.schedule),
          data.deadline===null?'':'Cancellation deadline '+date(data.deadline),data.arrangement,expected].filter(Boolean).join('\n')}
      confirmText={action==='pass'?'Issue Auction Pass':'Confirm cancellation'} onConfirm={()=>void submit()}/>
  </section>;
}
