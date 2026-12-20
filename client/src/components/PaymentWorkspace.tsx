import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {feeActivityChanged} from '../hooks/useNotifications';
import {tenderTimeLabel} from '../types/tender-schedule';
import {SearchInput} from './SearchInput';
import {SearchableSelect} from './SearchableSelect';
import {BillingAmountInput} from './BillingAmountInput';
import {ContextHelp} from './ContextHelp';
import {ConfirmModal} from './ConfirmModal';
import {RefundRequestForm} from './RefundWorkspace';
import {BillingHeading,BillingStatus,BillingTable,PrimaryMetrics,billingButton,billingPrimary} from './BillingPresentation';
import {paymentButton as button,paymentField as field,paymentJson,paymentMoney as money,
  PaymentSubmission,paymentPrimary as primary,ReceivingBank} from './PaymentSubmission';

type Balance={due:number;verifiedCash:number;cashApplied:number;tds:number;excess:number;outstanding:number;excessCash:number;unappliedTds:number};
type Quote={id:string;organization_id:string;revision:number;reference:string;company:string;quantity:number|null;title:string|null;
  procurement:string|null;original_bank:number;token_covered:number;cancel_eligible:number|null;auction_id:string|null};
export type DirectoryRow=Quote&{claim_id:string|null;claim_status:string;submitted_at:number|null;submitted_reference:string|null;reported_paise:number|null;balance:Balance};
type Bank={version:number;values:Record<string,string>};
type Claim={id:string;reference:string|null;reported_paise:number;transfer_date:string;method:string;
  submitted_at:number;bank_version:number;status:'verified'|'rejected'|null;receipt_number:string|null;reason:string|null;
  decided_at:number|null;verified_reference:string|null;verified_date:string|null;cash_applied:number|null;
  tds_applied:number|null;excess:number|null;remaining:number|null;reversed_at:number|null;reversal_reason:string|null;
  reported_at:number|null;report_reason:string|null;verifier:string|null};
type Unallocated={id:string;reference:string;amount_paise:number;transfer_date:string;resolution:string};
type Detail={quote:Quote;balance:Balance;manage:boolean;open:boolean;restriction?:string|null;bank:Bank|null;bankVersions:Bank[];
  link?:{expires_at:number};pending:boolean;claims:Claim[];unallocated:Unallocated[];more:boolean};
export type Token={id:string;organization_id:string;company:string;reference:string;obligation_id:string;quote_revision:number;
  quantity:number;unit_paise:number;issued_at:number;reversal_claim:string|null;receipt_claim:string|null;receipt_number:string|null;canDownload:boolean;
  allocated_count:number;consumed_count:number;refund_count:number;origin:string};
export type PendingPurchase={id:string;reference:string;revision:number;quantity:number;unit_paise:number;outstanding:number;status:string};

const panel='space-y-4 rounded-xl border border-slate-200 bg-white p-4';
const post=(payload:Record<string,unknown>):RequestInit=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
const stamp=(date:number)=>tenderTimeLabel(new Date(date).toISOString());
const labels:Record<string,string>={unsubmitted:'No submission',pending:'Pending verification',verified:'Verified',rejected:'Rejected',reversed:'Reversed'};
const subject=(quote:Quote)=>quote.quantity?'Advance token purchase':[quote.title,quote.procurement].filter(Boolean).join(' · ');

export function usePaymentRead<T>(url:string) {
  const [result,setResult]=useState<{url:string;data?:T;error?:string}>();
  const [loading,setLoading]=useState(true);
  const [generation,setGeneration]=useState(0);
  const reload=useCallback(()=>setGeneration(value=>value+1),[]);
  useEffect(()=>{
    const request=new AbortController();
    setLoading(true);
    paymentJson<T>(url,{signal:request.signal})
      .then(data=>{if(!request.signal.aborted)setResult({url,data});})
      .catch(failure=>{if(!request.signal.aborted)setResult({url,error:failure.message});})
      .finally(()=>{if(!request.signal.aborted)setLoading(false);});
    return ()=>request.abort();
  },[url,generation]);
  useEffect(()=>{
    window.addEventListener(feeActivityChanged,reload);
    window.addEventListener('focus',reload);
    return ()=>{window.removeEventListener(feeActivityChanged,reload);window.removeEventListener('focus',reload);};
  },[reload]);
  return {data:result?.url===url?result.data:undefined,error:result?.url===url?result.error??'':'',
    loading:loading||result?.url!==url,reload};
}

export function FinancialPagination({page,more,setPage}:{page:number;more:boolean;setPage:(value:number)=>void}) {
  if (!page&&!more) return null;
  return <nav aria-label="Payment pagination" className="flex items-center gap-3 text-sm">
    <button className={button} type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
    <span>Page {page+1}</span>
    <button className={button} type="button" disabled={!more} onClick={()=>setPage(page+1)}>Next</button>
  </nav>;
}

export function PaymentWorkspace({admin=false}:{admin?:boolean}) {
  const [params,setParams]=useSearchParams();
  const id=params.get('quote');
  const revision=params.get('revision');
  const realm=admin?'admin':'customer';
  const endpoint='/api/'+realm+'/billing/payments';
  if (id&&revision) return <div className="space-y-3">
    <button type="button" className={button} onClick={()=>{
      const next=new URLSearchParams(params);next.delete('quote');next.delete('revision');setParams(next);
    }}>Back to payments</button>
    <PaymentDetail key={id+':'+revision} path={endpoint+'/'+encodeURIComponent(id)+'/'+encodeURIComponent(revision)} endpoint={endpoint} admin={admin}/>
  </div>;
  return <PaymentDirectory endpoint={endpoint} admin={admin}
    open={quote=>{
      const next=new URLSearchParams(params);next.set('quote',quote.id);next.set('revision',String(quote.revision));setParams(next);
    }}/>;
}

function PaymentDirectory({endpoint,admin,open}:{endpoint:string;admin:boolean;open:(quote:Quote)=>void}) {
  const [search,setSearch]=useState('');
  const [q,setQuery]=useState('');
  const [params,setParams]=useSearchParams();
  const status=params.get('status')??'';
  const [page,setPage]=useState(0);
  const onSearch=useCallback((value:string)=>{setQuery(value);setPage(0);},[]);
  const {data,error,loading,reload}=usePaymentRead<{rows:DirectoryRow[];more:boolean}>(endpoint+'?'+new URLSearchParams({q,status,page:String(page)}));
  return <section className={panel}>
    <h1 className="text-2xl font-bold">{admin?'Payment verification':'Payments'}</h1>
    <div className="grid items-start gap-3 sm:grid-cols-2">
      <SearchInput showLabel label="Search payments" placeholder={admin?'Company, quotation or bank reference':'Company or quotation reference'}
        value={search} onChange={setSearch} onSearch={onSearch}/>
      <SearchableSelect label="Submission status" placeholder="All statuses" value={status}
        options={Object.entries(labels).map(([id,primary])=>({id,primary}))}
        onChange={value=>{const next=new URLSearchParams(params);if(value)next.set('status',value);else next.delete('status');setParams(next);setPage(0);}}/>
    </div>
    {error?<p role="alert">{error} <button type="button" className={button} onClick={reload}>Retry</button></p>:
      loading||!data?<p role="status">Loading payments…</p>:!data.rows.length?<p>No payments match these filters.</p>:
      <PaymentRows rows={data.rows} action={row=><button type="button" className={button} onClick={()=>open(row)}>
        {admin&&row.claim_status==='pending'?'Review submission':'View payment record'}
      </button>}/>}
    <FinancialPagination page={page} more={Boolean(data?.more)} setPage={setPage}/>
  </section>;
}

export function PaymentRows({rows,action,showCompanyId=false}:{rows:DirectoryRow[];action:(row:DirectoryRow)=>ReactNode;showCompanyId?:boolean}) {
  return <BillingTable label="Payment records" columns={['Quotation and company','Submission',{label:'Reported',numeric:true},{label:'Outstanding',numeric:true},'Action']}>
    {rows.map(row=><tr key={row.claim_id??row.id+':'+row.revision}>
      <td><strong>{row.reference} · v{row.revision}</strong><p className="break-words text-xs text-slate-600">{row.company}{showCompanyId&&' · '+row.organization_id}</p><p>{subject(row)}</p></td>
      <td><BillingStatus tone={row.token_covered||row.claim_status==='verified'?'success':row.claim_status==='pending'?'attention':row.claim_status==='rejected'?'restricted':'neutral'}>
        {row.token_covered?'Covered by token':labels[row.claim_status]}</BillingStatus>{row.submitted_reference&&<p className="break-words">{row.submitted_reference}</p>}{row.submitted_at&&<p className="text-xs">{stamp(row.submitted_at)}</p>}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{row.reported_paise==null?'—':money(row.reported_paise)}</td><td className="whitespace-nowrap text-right tabular-nums">{row.token_covered?'—':money(row.balance.outstanding)}</td>
      <td>{action(row)}</td>
    </tr>)}
  </BillingTable>;
}

export function PaymentDetail({path,endpoint,admin,company,claim}:{path:string;endpoint:string;admin:boolean;company?:string;claim?:string}) {
  const [page,setPage]=useState(0);
  const filters=new URLSearchParams({page:String(page)});
  if (company) filters.set('company',company);
  if (claim) filters.set('claim',claim);
  const {data,error,loading,reload}=usePaymentRead<Detail>(path+'?'+filters);
  const [notice,setNotice]=useState('');
  const [action,setAction]=useState<{kind:'verify'|'reject'|'reverse'|'report';claim:Claim}>();
  if (!data) return error?<p role="alert">{error} <button type="button" className={button} onClick={reload}>Retry</button></p>:
    <p role="status">Loading payment record…</p>;
  const {quote,balance,manage,bank,open,claims}=data;
  const realm=admin?'admin':'customer';
  const heading=quote.cancel_eligible===1?(data.pending?'Cancelled · payment under reconciliation':'Cancelled · review financial outcome'):
    quote.token_covered?'Covered by an auction token':open?(data.pending?'Pending bank verification':'Outstanding'):
    (balance.outstanding===0?'Settled':'Closed to new payments');
  return <div className="space-y-4">
    <section className={panel}>
      <h1 className="text-2xl font-bold">Payment record · {quote.reference} v{quote.revision}</h1>
      <p>{quote.company} · {subject(quote)}</p>
      <Link className={button} to={`/${realm}/billing/quotations?${quote.quantity?'kind=token&':''}quote=${encodeURIComponent(quote.id)}`}>View quotation</Link>
      {quote.cancel_eligible!==null&&quote.auction_id&&<Link className={button} to={admin
        ?'/admin/billing/refunds/company/'+encodeURIComponent(quote.organization_id)
        :'/customer/auctions/'+encodeURIComponent(quote.auction_id)}>Review cancellation and refund options</Link>}
      <p className="font-semibold">{heading}</p>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div><dt>Original payable</dt><dd className="font-semibold">{money(balance.due)}</dd></div>
        <div><dt>Verified cash <ContextHelp term="Verified payment">Cash recorded only after independent verification against the receiving bank.</ContextHelp></dt><dd className="font-semibold">{money(balance.verifiedCash)}</dd></div>
        <div><dt>Cash allocated</dt><dd className="font-semibold">{money(balance.cashApplied)}</dd></div>
        <div><dt>Verified TDS allocated <ContextHelp term="TDS">Verified withholding is applied only to the outstanding quotation. It is not bank cash or a refundable balance.</ContextHelp></dt><dd className="font-semibold">{money(balance.tds)}</dd></div>
        <div><dt>Outstanding <ContextHelp term="Outstanding amount">The part of the quotation still due after verified amounts allocated to it.</ContextHelp></dt><dd className="font-semibold">{quote.token_covered?money(0):money(balance.outstanding)}</dd></div>
        <div><dt>Excess cash to reconcile</dt><dd className="font-semibold">{money(balance.excessCash)}</dd></div>
      </dl>
      {bank&&<ReceivingBank bank={bank.values}/>}
      {data.restriction&&<p className="text-amber-800">{data.restriction}</p>}
      {!manage&&<p className="text-sm text-slate-600">Only the assigned employee or an active billing contact can manage this payment.</p>}
      {!claim&&manage&&open&&<FinanceLinkTools key={bank?.version} detail={data} path={path} onUpdate={reload}/>}
      {!claim&&manage&&open&&!data.pending&&bank&&<PaymentSubmission
        send={payload=>paymentJson(path+'/claims',post({...payload,bankVersion:bank.version}))}
        onSubmitted={()=>{setNotice('Payment reference submitted for independent verification.');setPage(0);reload();}}/>}
      {error&&<p role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Payment history</h2>
      {loading&&<p role="status">Refreshing payment history…</p>}
      {!claims.length&&<p>No transfers have been submitted.</p>}
      {claims.map(item=><article key={item.id} className="space-y-2 rounded-lg border p-3 text-sm">
        <h3 className="font-semibold">{labels[item.reversed_at?'reversed':item.status??'pending']} · {money(item.reported_paise)}</h3>
        <p>{[item.reference,item.method,item.transfer_date,stamp(item.submitted_at)].filter(Boolean).join(' · ')}</p>
        {item.status==='verified'&&<p>Verified {money((item.cash_applied??0)+(item.excess??0))} in cash and {money(item.tds_applied??0)} TDS.
          {item.decided_at&&' '+stamp(item.decided_at)}{item.verified_reference&&' · '+item.verified_reference}</p>}
        {item.status==='verified'&&<p>Cash allocated {money(item.cash_applied??0)} · Excess cash {money(item.excess??0)}
          {item.remaining!=null&&' · Outstanding at verification '+money(item.remaining)}
          {item.verified_date&&' · Bank date '+item.verified_date}{item.verifier&&' · Verified by '+item.verifier}</p>}
        {item.reason&&<p className="break-words">{item.reason}</p>}
        {item.reversal_reason&&<p className="break-words">Reversal reason: {item.reversal_reason}</p>}
        {item.reported_at&&<p>Reported for review{item.report_reason?' · '+item.report_reason:''}</p>}
        <div className="flex flex-wrap gap-2">
          {manage&&<a className={button} href={endpoint+'/docs/'+encodeURIComponent(item.id)+'/acknowledgment'}>Submission acknowledgment</a>}
          {manage&&item.receipt_number&&<a className={button} href={endpoint+'/docs/'+encodeURIComponent(item.id)+'/receipt'}>Verified receipt</a>}
          {admin&&!item.status&&<><button type="button" className={primary} disabled={!open} onClick={()=>setAction({kind:'verify',claim:item})}>Verify bank credit</button>
            <button type="button" className={button} onClick={()=>setAction({kind:'reject',claim:item})}>Reject submission</button></>}
          {admin&&item.status==='verified'&&!item.reversed_at&&<button type="button" className={button}
            onClick={()=>setAction({kind:'reverse',claim:item})}>Reverse verified payment</button>}
          {!admin&&manage&&!item.status&&!item.reported_at&&<button type="button" className={button}
            onClick={()=>setAction({kind:'report',claim:item})}>Report this submission</button>}
        </div>
        {action?.claim.id===item.id&&<DecisionForm key={action.kind} endpoint={endpoint} banks={data.bankVersions} claim={item} action={action.kind}
          company={quote.company} onCancel={()=>setAction(undefined)}
          onSaved={()=>{setAction(undefined);setNotice('Payment decision recorded.');reload();}}/>}
      </article>)}
      {!claim&&<FinancialPagination page={page} more={data.more} setPage={setPage}/>}
    </section>
    {!claim&&admin&&(!open||data.unallocated.length>0)&&<section className={panel}>
      <h2 className="text-lg font-semibold">Unallocated bank credits</h2>
      {data.unallocated.map(credit=><p key={credit.id} className="break-words text-sm">
        {credit.reference} · {money(credit.amount_paise)} · {credit.transfer_date} · {credit.resolution}
      </p>)}
      {!open&&<details><summary className="cursor-pointer font-semibold">Record an unallocated bank credit</summary>
        <UnallocatedForm path={path} quote={quote} banks={data.bankVersions} onSaved={()=>{setNotice('Bank credit recorded without allocation.');reload();}}/>
      </details>}
    </section>}
  </div>;
}

function FinanceLinkTools({detail,path,onUpdate}:{detail:Detail;path:string;onUpdate:()=>void}) {
  const [days,setDays]=useState('30');
  const [generated,setGenerated]=useState<{link:string;expiresAt:number}>();
  const [error,setError]=useState('');
  const [copied,setCopied]=useState(false);
  const [busy,setBusy]=useState(false);
  const [action,setAction]=useState<'replace'|'revoke'>();
  const active=Boolean(detail.link);
  const link=generated?.expiresAt===detail.link?.expires_at?generated?.link:undefined;
  async function update() {
    if (!action||busy) return;
    setBusy(true);setError('');setCopied(false);
    try {
      const result=await paymentJson<{link:string|null;expiresAt:number|null}>(path+'/link',post({action,days:Number(days),operationId:crypto.randomUUID()}));
      setGenerated(result.link&&result.expiresAt?{link:result.link,expiresAt:result.expiresAt}:undefined);onUpdate();
    } catch (failure) {setError(failure instanceof Error?failure.message:'Finance link update failed.');}
    finally {setAction(undefined);setBusy(false);}
  }
  return <section className="space-y-2 rounded-lg border p-3 text-sm">
    <h3 className="font-semibold">Finance link <ContextHelp term="Finance link">A private, expiring link for an external payer to view instructions and submit a reference for this quotation.</ContextHelp></h3>
    {detail.link&&<p>Active until {stamp(detail.link.expires_at)}</p>}
    <div className="flex flex-wrap items-end gap-2">
      <label>Validity in days<input type="number" min="1" max="365" value={days} className={field+' w-32'} onChange={event=>setDays(event.target.value)}/></label>
      <button type="button" className={button} disabled={busy||!/^\d+$/.test(days)||Number(days)<1||Number(days)>365}
        onClick={()=>setAction('replace')}>{active?'Replace finance link':'Create finance link'}</button>
      {active&&<button type="button" className={button} disabled={busy} onClick={()=>setAction('revoke')}>Revoke finance link</button>}
    </div>
    {link&&<div className="flex flex-wrap gap-2">
      <label className="min-w-0 flex-1">Shareable finance link<input value={link} readOnly className={field} autoComplete="off" onFocus={event=>event.target.select()}/></label>
      <button type="button" className={button} onClick={()=>void navigator.clipboard.writeText(link).then(()=>setCopied(true)).catch(()=>setError('Select and copy the link from the field.'))}>Copy link</button>
    </div>}
    {copied&&<p role="status">Finance link copied.</p>}{error&&<p role="alert">{error}</p>}
    <ConfirmModal isOpen={Boolean(action)} title={action==='revoke'?'Revoke finance link':'Create finance link'} isLoading={busy}
      message={`${detail.quote.company} · ${detail.quote.reference}. Any previous link will stop working.`}
      onConfirm={()=>void update()} onCancel={()=>setAction(undefined)}/>
  </section>;
}

function DecisionForm({endpoint,claim,banks,action,company,onSaved,onCancel}:{endpoint:string;claim:Claim;banks:Bank[];
  action:'verify'|'reject'|'reverse'|'report';company:string;onSaved:()=>void;onCancel:()=>void}) {
  const [cash,setCash]=useState('');
  const [tds,setTds]=useState('');
  const [bank,setBank]=useState(claim.bank_version);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [confirm,setConfirm]=useState<Record<string,unknown>>();
  const attempt=useRef<{key:string;contents:string}|null>(null);
  const reversing=action==='reverse';
  const verifying=action==='verify';
  function review(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    const pin=event.currentTarget.elements.namedItem('pin');
    if (pin instanceof HTMLInputElement) pin.value='';
    setConfirm({...fields,action,receivingBankVersion:verifying?bank:undefined,confirmBankCredit:fields.confirmBankCredit==='on'});
  }
  async function save() {
    if (!confirm||busy) return;
    const {pin,...values}=confirm;
    const contents=JSON.stringify(values);
    if (attempt.current?.contents!==contents) attempt.current={key:crypto.randomUUID(),contents};
    setBusy(true);setError('');
    try {
      await paymentJson(endpoint+'/claims/'+encodeURIComponent(claim.id)+(reversing?'/reversal':action==='report'?'/report':'/decision'),
        post({...confirm,operationId:attempt.current.key}));
      onSaved();
    } catch (failure) {setError(failure instanceof Error?failure.message:'Payment decision failed.');}
    finally {setBusy(false);setConfirm(undefined);}
  }
  const title=verifying?'Confirm independently verified bank credit':reversing?'Confirm reversal of verified payment':
    action==='report'?'Report payment submission':'Reject payment submission';
  return <form onSubmit={review} className="space-y-3 rounded-lg border bg-slate-50 p-3">
    <fieldset disabled={busy} className="space-y-3">
      {verifying&&<>
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Actual verified cash (INR)<BillingAmountInput name="cash" className={field} required value={cash} onValueChange={setCash}/></label>
          <label>Verified transfer reference<input name="verifiedReference" className={field} required maxLength={80}/></label>
          <label>Verified transfer date<input type="date" name="verifiedDate" className={field} required/></label>
          <label>Receiving account version<select value={bank} onChange={event=>setBank(Number(event.target.value))} className={field}>
            {banks.map(item=><option key={item.version} value={item.version}>v{item.version} · {item.values.bankName} · ending {item.values.accountNumber?.slice(-4)}</option>)}
          </select></label>
          <label>Verified TDS (INR)<BillingAmountInput name="tds" className={field} value={tds} onValueChange={setTds}/></label>
          <label>TDS evidence reference<input name="tdsEvidence" className={field} maxLength={500} required={Number(tds)>0}/></label>
        </div>
        <label className="flex items-start gap-2"><input type="checkbox" name="confirmBankCredit" required/>I independently checked the bank account and confirmed this credit.</label>
      </>}
      <label className="block">{verifying?'Reconciliation note':reversing?'Reversal reason':action==='report'?'Report reason':'Rejection reason'}
        <textarea name="reason" className={field} required={!verifying} maxLength={500}/></label>
      {reversing&&<label className="block">Admin Security PIN<input type="password" name="pin" inputMode="numeric" autoComplete="off"
        className={field} minLength={6} maxLength={8} required/></label>}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <div className="flex gap-2"><button type="submit" className={primary} disabled={busy}>Review decision</button>
      <button type="button" className={button} disabled={busy} onClick={onCancel}>Cancel</button></div>
    <ConfirmModal isOpen={Boolean(confirm)} title={title} isLoading={busy} variant={reversing?'danger':'primary'}
      message={`${company}. ${verifying?`Verified cash INR ${cash} and verified TDS INR ${tds||'0'} will be recorded.`:
        reversing?'This appends a reversal and can change the outstanding balance and available tokens.':
          action==='report'?'Admin will review the pending claim. Previously shared finance links will be revoked.':'The submitted reference will remain in the history with the rejection reason.'}`}
      onConfirm={()=>void save()} onCancel={()=>setConfirm(undefined)}/>
  </form>;
}

function UnallocatedForm({path,quote,banks,onSaved}:{path:string;quote:Quote;banks:Bank[];onSaved:()=>void}) {
  const [cash,setCash]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const attempt=useRef<{key:string;contents:string}|null>(null);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form=event.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    const contents=JSON.stringify(data);
    if (attempt.current?.contents!==contents) attempt.current={key:crypto.randomUUID(),contents};
    setBusy(true);setError('');
    try {
      await paymentJson(path+'/unallocated',post({...data,receivingBankVersion:Number(data.receivingBankVersion),
        confirmBankCredit:data.confirmBankCredit==='on',operationId:attempt.current.key}));
      form.reset();setCash('');onSaved();
    } catch (failure) {setError(failure instanceof Error?failure.message:'Bank credit could not be recorded.');}
    finally {setBusy(false);}
  }
  return <form onSubmit={event=>void submit(event)} className="mt-3 space-y-3">
    <p className="text-sm">Record verified credit for outside reconciliation. This does not apply the amount to the quotation, issue tokens, or generate a receipt.</p>
    <fieldset disabled={busy} className="grid gap-2 sm:grid-cols-2">
      <label>Verified credit (INR)<BillingAmountInput name="cash" className={field} value={cash} onValueChange={setCash} required/></label>
      <label>Bank reference<input name="reference" className={field} maxLength={80} required/></label>
      <label>Transfer date<input name="transferDate" type="date" className={field} required/></label>
      <label>Receiving bank version<select name="receivingBankVersion" className={field} defaultValue={quote.original_bank}>
        {banks.map(item=><option key={item.version} value={item.version}>v{item.version} · {item.values.bankName}</option>)}
      </select></label>
      <label className="sm:col-span-2">Manual reconciliation note<textarea name="reason" className={field} maxLength={500} required/></label>
      <label className="flex items-center gap-2 sm:col-span-2"><input type="checkbox" name="confirmBankCredit" required/>I independently verified the receiving bank credit for {quote.company}.</label>
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    <button type="submit" className={primary} disabled={busy}>Save unallocated credit</button>
  </form>;
}

export function IssuedTokenRows({rows,admin=false}:{rows:Token[];admin?:boolean}) {
  return <BillingTable label="Issued token history" columns={['Purchase or pass','Issued on',{label:'Quantity',numeric:true},
    {label:'Unit price',numeric:true},'Entitlement status','Action']}>
    {rows.map(item=><tr key={item.id}>
      <td><strong className="whitespace-nowrap">{item.reference}</strong><p className="text-xs text-slate-600">{item.origin==='cancellation'?'Auction Pass':'Purchased tokens'}</p></td>
      <td className="whitespace-nowrap">{stamp(item.issued_at)}</td><td className="text-right tabular-nums">{item.quantity}</td>
      <td className="whitespace-nowrap text-right tabular-nums">{money(item.unit_paise)}</td>
      <td>{item.reversal_claim?<BillingStatus tone="restricted">Funding reversed</BillingStatus>:<>
        <p className="font-semibold">{item.quantity-item.allocated_count-item.refund_count} available</p>
        <p className="text-xs text-slate-600">{item.allocated_count-item.consumed_count} reserved · {item.consumed_count} consumed</p>
        {item.refund_count>0&&<p className="text-xs text-slate-600">{item.refund_count} refund-locked or refunded</p>}
      </>}</td>
      <td><Link className={billingButton+' whitespace-nowrap'} to={tokenCollection(item,admin)}>{item.origin==='cancellation'?'View Auction Pass':'View tokens'}</Link></td>
    </tr>)}
  </BillingTable>;
}

function tokenCollection(item:Pick<Token,'id'|'organization_id'>,admin:boolean) {
  return (admin?'/admin/billing/tokens/company/'+encodeURIComponent(item.organization_id):'/customer/billing/tokens')+'?purchase='+encodeURIComponent(item.id);
}

export function TokenCollection({token,admin=false,company}:{token:string;admin?:boolean;company?:string}) {
  const [params,setParams]=useSearchParams();
  const parsed=Number(params.get('page')??0);
  const page=Number.isSafeInteger(parsed)&&parsed>=0&&parsed<=Math.floor((Number.MAX_SAFE_INTEGER-1)/20)?parsed:0;
  const realm=admin?'admin':'customer',root=`/${realm}/billing`;
  const result=usePaymentRead<{issue:Token;rows:{ordinal:number;status:string}[];more:boolean}>(
    `/api${root}/tokens/${encodeURIComponent(token)}/units?`+new URLSearchParams({page:String(page),...(admin&&company?{company}:{})}));
  const item=result.data?.issue;
  const home=(admin&&company?root+'/tokens/company/'+encodeURIComponent(company):root+'/tokens');
  return <section className={panel}>
    <BillingHeading title={item?.reference??'Entitlements'} description={item?`${item.quantity} ${item.origin==='cancellation'?'Auction Pass':'tokens'} · ${money(item.unit_paise)} per entitlement`:'View individual entitlements and purchase records.'}
      actions={<Link className={billingButton} to={home}>Back to token history</Link>}/>
    {result.error?<p role="alert">{result.error}</p>:!item||!result.data?<p role="status">Loading entitlements…</p>:<>
      <nav aria-label="Purchase documents" className="flex flex-wrap gap-2">
        <Link className={billingButton} to={`${root}/quotations?${item.origin==='cancellation'?'':'kind=token&'}quote=${encodeURIComponent(item.obligation_id)}`}>{item.origin==='cancellation'?'View originating quotation':'View purchase quotation'}</Link>
        <Link className={billingButton} to={admin?`${root}/payments/company/${encodeURIComponent(item.organization_id)}/quote/${encodeURIComponent(item.obligation_id)}/${item.quote_revision}`:
          `${root}/payments?quote=${encodeURIComponent(item.obligation_id)}&revision=${item.quote_revision}`}>View funding record</Link>
        {item.canDownload&&item.receipt_claim&&<a className={billingButton} href={`/api${root}/payments/docs/${encodeURIComponent(item.receipt_claim)}/receipt`}>Settlement receipt</a>}
      </nav>
      {result.data.rows.length?<BillingTable label="Individual entitlements" columns={['Entitlement','Status','Action']}>
        {result.data.rows.map(unit=><tr key={unit.ordinal}><td>{item.origin==='cancellation'?'Auction Pass':`Token ${unit.ordinal}`}</td>
          <td><BillingStatus tone={unit.status==='Available'?'success':unit.status==='Refund locked'?'attention':'neutral'}>{unit.status}</BillingStatus></td>
          <td><Link className={billingButton} to={tokenCollection(item,admin)+'&token='+encodeURIComponent(token)+'&ordinal='+unit.ordinal+'&page='+page}>View details</Link></td></tr>)}
      </BillingTable>:<p>No entitlements on this page.</p>}
      <FinancialPagination page={page} more={result.data.more} setPage={value=>setParams({purchase:token,page:String(value)})}/>
    </>}
  </section>;
}

export function PendingTokenRows({rows,admin=false,company}:{rows:PendingPurchase[];admin?:boolean;company?:string}) {
  const realm=admin?'admin':'customer';
  return <BillingTable label="Pending token purchases" columns={['Quotation','Status',{label:'Unit price',numeric:true},{label:'Balance',numeric:true},'Action']}>
    {rows.map(item=><tr key={item.id}><td><strong>{item.reference}</strong><p className="text-xs text-slate-600">{item.quantity} requested</p></td>
    <td><BillingStatus tone="attention">{item.status}</BillingStatus></td><td className="whitespace-nowrap text-right tabular-nums">{money(item.unit_paise)}</td>
    <td className="whitespace-nowrap text-right tabular-nums">{money(item.outstanding)}<p className="text-xs">{item.status==='Awaiting acceptance'?'Quote value':'Outstanding'}</p></td>
    <td><div className="flex flex-wrap gap-2">
      <Link className={billingButton} to={`/${realm}/billing/quotations?kind=token&quote=${encodeURIComponent(item.id)}`}>View purchase quotation</Link>
      {item.status==='Payment outstanding'&&<Link className={billingButton} to={admin&&company
        ?`/admin/billing/payments/company/${encodeURIComponent(company)}/quote/${encodeURIComponent(item.id)}/${item.revision}`
        :`/customer/billing/payments?quote=${encodeURIComponent(item.id)}&revision=${item.revision}`}>View payment record</Link>}
    </div></td></tr>)}
  </BillingTable>;
}

export function TokenWorkspace() {
  const [params,setParams]=useSearchParams();
  const [search,setSearch]=useState('');
  const [q,setQuery]=useState('');
  const [page,setPage]=useState(0);
  const pending=params.get('section')==='pending';
  const onSearch=useCallback((value:string)=>{setQuery(value);setPage(0);},[]);
  const query=new URLSearchParams({q,page:String(page)});
  const result=usePaymentRead<{available:string;totals:Record<string,string>;rows:Token[];more:boolean}>('/api/customer/billing/tokens?'+(pending?'':query));
  const token=params.get('token'),ordinal=params.get('ordinal'),purchase=params.get('purchase');
  if (token&&ordinal) return <TokenAllocation token={token} ordinal={ordinal}/>;
  if (purchase) return <TokenCollection token={purchase}/>;
  return <section className={panel+' min-w-0'}>
    <h1 className="text-2xl font-bold">Auction tokens <ContextHelp term="Auction token">One verified token covers one eligible auction service.</ContextHelp></h1>
    {result.data&&<div className="space-y-2">
      <p className="text-sm font-semibold">Available entitlements {new Intl.NumberFormat('en-IN').format(BigInt(result.data.available))}</p>
      <PrimaryMetrics items={Object.entries({purchased:'Available purchased tokens',passes:'Available Auction Passes',reserved:'Reserved',consumed:'Consumed'})
        .map(([key,label])=>({label,value:new Intl.NumberFormat('en-IN').format(BigInt(result.data!.totals[key])),highlight:key==='purchased'}))}/>
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
        {Object.entries({refundLocked:'Refund-locked',refunded:'Refunded',reversed:'Funding reversed'})
          .filter(([key])=>key!=='reversed'||result.data!.totals[key]!=='0').map(([key,label])=><div className="flex gap-1.5" key={key}>
            <dt>{label}</dt><dd className="font-semibold tabular-nums">{new Intl.NumberFormat('en-IN').format(BigInt(result.data!.totals[key]))}</dd>
          </div>)}
      </dl>
    </div>}
    <nav aria-label="Token history" className="flex flex-wrap gap-2">
      <button className={button} type="button" aria-pressed={!pending} onClick={()=>{setParams({});setPage(0);}}>Issued history</button>
      <button className={button} type="button" aria-pressed={pending} onClick={()=>{setParams({section:'pending'});setPage(0);}}>Pending purchases</button>
    </nav>
    <SearchInput showLabel label="Search token history" placeholder="Company or quotation reference" value={search} onChange={setSearch} onSearch={onSearch}/>
    {pending?<CustomerPendingPurchases q={q} page={page} setPage={setPage}/>:
      <>{result.error?<p role="alert">{result.error} <button type="button" className={button} onClick={result.reload}>Retry</button></p>:
        result.loading||!result.data?<p role="status">Loading token history…</p>:!result.data.rows.length?<p>{q?'No token purchases match this search.':'No verified token purchases yet.'}</p>:
        <IssuedTokenRows rows={result.data.rows}/>}
        <FinancialPagination page={page} more={Boolean(result.data?.more)} setPage={setPage}/></>}
  </section>;
}

export function TokenAllocation({token,ordinal,admin=false}:{token:string;ordinal:string;admin?:boolean}) {
  const root=admin?'/admin/billing':'/customer/billing';
  const [params]=useSearchParams();
  const {companyId}=useParams();
  const back=params.get('purchase')===token?(admin&&companyId?root+'/tokens/company/'+encodeURIComponent(companyId):root+'/tokens')+
    '?'+new URLSearchParams({purchase:token,page:params.get('page')??'0'}):root+'/tokens';
  const {data,error,loading,reload}=usePaymentRead<{
    reference:string;ordinal:number;unitPaise:number;available:boolean;origin:string;canRequestRefund:boolean;
    refund?:{id:string;status:string};history:{auction_id:string|null;reserved_at:number;started_at:number|null;restored_at:number|null}[];
    reservation?:{obligation_id:string;auction_id:string|null;started_at:number|null};
    funding:{receipt:string;cashPaise:number;tdsPaise:number}[];
  }>('/api'+root+'/tokens/'+encodeURIComponent(token)+'/'+encodeURIComponent(ordinal));
  return <section className={panel}>
    <Link className={billingPrimary} to={back}>Back to tokens</Link>
    {error?<p role="alert">{error} <button className={button} onClick={reload}>Retry</button></p>:
      loading||!data?<p role="status">Loading token…</p>:<>
        <h2 className="text-xl font-semibold">{data.reference} · {data.origin==='cancellation'?'Auction Pass':'Token '+data.ordinal}</h2>
        {data.origin==='cancellation'&&<a className={button} href={'/api'+root+'/tokens/'+encodeURIComponent(token)+'/confirmation.pdf'}>
          Download Auction Pass confirmation
        </a>}
        <p>{data.refund?(data.refund.status==='completed'?'Refunded':'Refund locked'):data.reservation?(data.reservation.started_at?'Consumed':'Reserved'):
          data.available?'Available':'Funding reversed'} · Original unit price {money(data.unitPaise)}</p>
        {data.reservation&&<p><Link className="underline" to={root+'/quotations?quote='+encodeURIComponent(data.reservation.obligation_id)}>
          {data.reservation.auction_id??'Service quotation'}</Link>{data.reservation.started_at?' · Started '+stamp(data.reservation.started_at):''}</p>}
        <ul className="space-y-1">{data.funding.map(source=><li key={source.receipt}>
          {source.receipt} · {money(source.cashPaise)} verified cash · {money(source.tdsPaise)} verified TDS
        </li>)}</ul>
        {data.history.length>0&&<ul aria-label="Token reservation history" className="space-y-1">{data.history.map(item=><li key={item.reserved_at+'-'+item.auction_id}>
          {item.auction_id??'Auction'} · Reserved {stamp(item.reserved_at)}{item.started_at&&' · Consumed '+stamp(item.started_at)}
          {item.restored_at&&' · Restored '+stamp(item.restored_at)}</li>)}</ul>}
        {data.refund&&<Link className={button} to={root+'/refunds?refund='+encodeURIComponent(data.refund.id)}>View refund</Link>}
        {!admin&&data.canRequestRefund&&<RefundRequestForm source={{issueId:token,ordinal:data.ordinal}}
          cash={data.funding.reduce((sum,item)=>sum+item.cashPaise,0)} onSuccess={reload}/>}
      </>}
  </section>;
}

function CustomerPendingPurchases({q,page,setPage}:{q:string;page:number;setPage:(value:number)=>void}) {
  const {data,error,loading,reload}=usePaymentRead<{rows:PendingPurchase[];more:boolean}>(
    '/api/customer/billing/tokens/pending?'+new URLSearchParams({q,page:String(page)}));
  return <>
    {error?<p role="alert">{error} <button type="button" className={button} onClick={reload}>Retry</button></p>:
      loading||!data?<p role="status">Loading pending purchases…</p>:!data.rows.length?<p>No pending purchases match this view.</p>:
      <PendingTokenRows rows={data.rows}/>}
    <FinancialPagination page={page} more={Boolean(data?.more)} setPage={setPage}/>
  </>;
}
