import {useRef,useState,type FormEvent} from 'react';
import {SearchableSelect} from '../../components/SearchableSelect';
import {tenderTimeLabel} from '../../types/tender-schedule';
import {billingField,FormMessage,ProtectedBillingDialog,SaveActions,saveSettings,settingsUrl,type PinStatus,type Version} from './BillingSettingsControls';
import {BillingTextFields,type TextFields} from './BillingProfileForms';
import {errorMessage,panel,secondary} from './CompanyPeople';
import {SettingsHistory} from './BillingAudit';
import type {ResponsibleEmployee} from './ResponsibilityControls';

const bankFields=[
  {key:'bankName',label:'Bank name',max:150},{key:'holder',label:'Account holder',max:200},
  {key:'accountNumber',label:'Account number',max:34},{key:'ifsc',label:'IFSC',max:11},
  {key:'branch',label:'Branch',max:150,optional:true},
];
function bankDraft(values:TextFields|null):TextFields { return {...values,accountNumber:''}; }

export function BankForm({initial,onSecurity}:{initial:Version<TextFields>;onSecurity:()=>void}) {
  const [current,setCurrent]=useState(initial);
  const [draft,setDraft]=useState(()=>bankDraft(initial.values));
  const [reason,setReason]=useState('');
  const [notice,setNotice]=useState('');
  const [review,setReview]=useState(false);
  const [history,setHistory]=useState(false);
  function discard() {setDraft(bankDraft(current.values));setReason('');setNotice('');}
  return <section className={panel}>
    <h2 className="text-lg font-bold">Bank Details</h2>
    <p className="mt-1 text-sm text-slate-600">Receiving account for manual transfers. Historical versions stay attached to the applicable records.</p>
    {current.values?<p className="mt-3 rounded-lg bg-slate-100 p-3 text-sm">Current version {current.revision} · {current.values.bankName} · {current.values.accountMask} · {current.values.ifsc}</p>:
      <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm">No receiving bank account is configured.</p>}
    <form className="mt-5 space-y-4" onSubmit={event=>{event.preventDefault();setNotice('');setReview(true);}}>
      <BillingTextFields fields={bankFields} values={draft} onChange={(key,value)=>setDraft(old=>({...old,[key]:value}))}/>
      <p className="text-sm text-slate-600">Enter the full receiving account number for each bank change. Leading zeros are preserved.</p>
      <label className="block font-semibold">Reason for bank change *<textarea required maxLength={500} rows={2} className={billingField} value={reason}
        onChange={event=>setReason(event.target.value)}/></label>
      <FormMessage error="" notice={notice}/>
      <SaveActions busy={false} label="Review bank change" onCancel={discard}/>
    </form>
    {review && <ProtectedBillingDialog title="Confirm receiving bank change" onCancel={()=>setReview(false)} onSecurity={onSecurity}
      onConfirm={async (pin,operationId)=>{
        const saved=await saveSettings<Version<TextFields>>(settingsUrl+'/bank',{expectedRevision:current.revision,values:draft,reason,pin,operationId});
        setCurrent(saved);setDraft(bankDraft(saved.values));setReason('');setReview(false);setHistory(false);setNotice('Receiving bank version saved.');
      }}>
      <dl className="space-y-2 break-words">
        <div><dt className="font-bold">Previous</dt><dd>{current.values?[current.values.bankName,current.values.holder,current.values.accountMask,current.values.ifsc,current.values.branch].filter(Boolean).join(' · '):'Unset'}</dd></div>
        <div><dt className="font-bold">Proposed</dt><dd>{[draft.bankName,draft.holder,'•••• '+draft.accountNumber.slice(-4),draft.ifsc,draft.branch].filter(Boolean).join(' · ')}</dd></div>
        <div><dt className="font-bold">Reason</dt><dd>{reason}</dd></div>
      </dl>
      <p>Future authorized instructions can use this account. Historical payment instructions retain their original version.</p>
    </ProtectedBillingDialog>}
    <button className={secondary+' mt-4'} type="button" aria-expanded={history} onClick={()=>setHistory(value=>!value)}>{history?'Hide bank history':'View bank history'}</button>
    {history && <SettingsHistory kind="bank"/>}
  </section>;
}

type ContactValues={employeeIds:string[]};
export function BillingContactsForm({companyName,endpoint,initial,candidates,onSecurity}:{
  companyName:string;endpoint:string;initial:Version<ContactValues>;candidates:ResponsibleEmployee[];onSecurity:()=>void;
}) {
  const [current,setCurrent]=useState(initial);
  const [selected,setSelected]=useState(initial.values?.employeeIds??[]);
  const [verified,setVerified]=useState(false);
  const [reason,setReason]=useState('');
  const [review,setReview]=useState(false);
  const [notice,setNotice]=useState('');
  const [history,setHistory]=useState(false);
  const available=candidates.filter(candidate=>!selected.includes(candidate.id));
  const directory=new Map(candidates.map(candidate=>[candidate.id,candidate]));
  const showName=(id:string)=>{const person=directory.get(id);return person?`${person.full_name} (${person.email})`:id;};
  const unverified=selected.some(id=>!directory.has(id));
  return <section className={panel}>
    <h2 className="text-lg font-bold">Authorized billing contacts</h2>
    <p className="mt-1 text-sm text-slate-600">Designate employees after verifying their authority with {companyName}. This designation is separate from procurement responsibility and descriptive billing contacts.</p>
    <form className="mt-5 space-y-4" onSubmit={event=>{event.preventDefault();if (verified&&!unverified) setReview(true);}}>
      <SearchableSelect label="Add an authorized employee" placeholder="Search by name or email" value="" allowClear={false}
        emptyMessage="No available eligible employees match."
        options={available.map(employee=>({id:employee.id,primary:employee.full_name,secondary:employee.email}))}
        onChange={id=>{if (id) {setSelected(ids=>ids.includes(id)?ids:[...ids,id]);setNotice('');}}}/>
      <div className="rounded-xl border border-slate-200 p-3">
        <p className="font-semibold">Selected employees</p>
        {selected.length===0?<p className="mt-1 text-sm text-slate-600">No billing authority is designated. An Admin can designate verified employees when available.</p>:
          <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">{selected.map(id=><li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 text-sm">
            <span className="break-all">{showName(id)}</span>
            <button type="button" className={secondary} aria-label={'Remove '+showName(id)} onClick={()=>setSelected(ids=>ids.filter(item=>item!==id))}>Remove</button>
          </li>)}</ul>}
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={verified} onChange={event=>setVerified(event.target.checked)}/>
        I verified this grant or removal of billing authority with the company.</label>
      <label className="block font-semibold">Company verification note *<textarea className={billingField} required maxLength={500} rows={2}
        value={reason} onChange={event=>setReason(event.target.value)}/></label>
      <FormMessage error={unverified?'Remove any ineligible selections before saving.':''} notice={notice}/>
      <SaveActions busy={false} disabled={unverified} label="Review contact change" onCancel={()=>{
        setSelected(current.values?.employeeIds??[]);setVerified(false);setReason('');setNotice('');
      }}/>
    </form>
    {review && <ProtectedBillingDialog title="Confirm billing contact change" onCancel={()=>setReview(false)} onSecurity={onSecurity}
      onConfirm={async (pin,operationId)=>{
        const saved=await saveSettings<Version<ContactValues>>(endpoint+'/contacts',{
          expectedRevision:current.revision,employeeIds:selected,companyVerified:verified,reason,pin,operationId,
        });
        setCurrent(saved);setSelected(saved.values?.employeeIds??[]);setVerified(false);setReason('');setReview(false);
        setNotice('Authorized billing contacts saved.');setHistory(false);
      }}>
      <p className="font-bold">{companyName}</p>
      <p className="break-words"><strong>Previous</strong> {current.values?.employeeIds.map(showName).join(', ')||'None'}</p>
      <p className="break-words"><strong>Proposed</strong> {selected.map(showName).join(', ')||'None'}</p>
      <p className="break-words"><strong>Verification</strong> {reason}</p>
      <p>Only active employees on the new list are designated for future billing actions. Removed contacts lose that authority immediately.</p>
    </ProtectedBillingDialog>}
    <button className={secondary+' mt-4'} type="button" aria-expanded={history} onClick={()=>setHistory(value=>!value)}>{history?'Hide contact history':'View contact history'}</button>
    {history && <SettingsHistory kind="contacts" organizationId={decodeURIComponent(endpoint.split('/').pop()??'')}/>}
  </section>;
}

export function SecurityForm({status,setStatus}:{status:PinStatus;setStatus:(status:PinStatus)=>void}) {
  const [mode,setMode]=useState<'change'|'reset'>('change');
  const [password,setPassword]=useState('');
  const [currentPin,setCurrentPin]=useState('');
  const [newPin,setNewPin]=useState('');
  const [confirmPin,setConfirmPin]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const submitting=useRef(false);
  function clear() {setPassword('');setCurrentPin('');setNewPin('');setConfirmPin('');}
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (submitting.current) return;
    if (newPin!==confirmPin) {setError('Enter the same Security PIN twice.');return;}
    submitting.current=true;setBusy(true);setError('');setNotice('');
    try {
      const name=status.configured?mode:'setup';
      const saved=await saveSettings<PinStatus>(settingsUrl+'/pin',{mode:name,password,currentPin,newPin,confirmPin});
      setStatus(saved);setNotice(name==='setup'?'Security PIN configured.':name==='reset'?'Security PIN reset.':'Security PIN changed.');
    } catch (failure) {
      setError(errorMessage(failure));
      if (failure && typeof failure==='object' && 'code' in failure && failure.code==='pin_locked' &&
          'lockedUntil' in failure && typeof failure.lockedUntil==='number') setStatus({...status,lockedUntil:failure.lockedUntil});
    } finally {clear();submitting.current=false;setBusy(false);}
  }
  const pinProps={className:billingField,type:'password',inputMode:'numeric' as const,autoComplete:'off',pattern:'[0-9]{6,8}',maxLength:8,required:true};
  return <section className={panel}>
    <h2 className="text-lg font-bold">Security PIN</h2>
    <p className="mt-1 text-sm text-slate-600">Your Security PIN is a separate confirmation for sensitive billing actions. It does not replace your Admin login.</p>
    <p className="mt-3 text-sm font-semibold">{status.configured?'Security PIN configured':'Security PIN setup required'}</p>
    {status.lockedUntil && status.lockedUntil>Date.now() && <p role="status" className="mt-2 text-sm">Protected actions are locked until {tenderTimeLabel(new Date(status.lockedUntil).toISOString())}.</p>}
    <form className="mt-5 max-w-xl space-y-4" onSubmit={event=>void submit(event)}>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        {status.configured && <label className="block font-semibold">Security action
          <select className={billingField} value={mode} onChange={event=>{setMode(event.target.value==='reset'?'reset':'change');clear();setError('');setNotice('');}}>
            <option value="change">Change Security PIN</option><option value="reset">Reset forgotten Security PIN</option>
          </select>
        </label>}
        <label className="block font-semibold">Admin login password *<input className={billingField} type="password" autoComplete="current-password"
          required maxLength={1024} value={password} onChange={event=>setPassword(event.target.value)}/></label>
        {status.configured && mode==='change' && <label className="block font-semibold">Current Security PIN *<input {...pinProps}
          value={currentPin} onChange={event=>setCurrentPin(event.target.value)}/></label>}
        <label className="block font-semibold">New Security PIN *<input {...pinProps} value={newPin} onChange={event=>setNewPin(event.target.value)}/></label>
        <label className="block font-semibold">Confirm new Security PIN *<input {...pinProps} value={confirmPin} onChange={event=>setConfirmPin(event.target.value)}/></label>
      </fieldset>
      <p className="text-sm text-slate-600">Use 6–8 digits. A reset requires your Admin password and leaves any active PIN lockout in effect.</p>
      <FormMessage error={error} notice={notice}/>
      <SaveActions label={status.configured?(mode==='reset'?'Reset PIN':'Change PIN'):'Set up PIN'} busy={busy}
        onCancel={()=>{clear();setError('');setNotice('');}}/>
    </form>
  </section>;
}

