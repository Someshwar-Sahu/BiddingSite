import {useEffect,useId,useState,type ChangeEvent,type ComponentProps,type FormEvent} from 'react';
import {ProcurementNumberInput} from '../../components/ProcurementNumberInput';
import {ImageUpload} from '../../components/ImageUpload';
import {refreshBranding} from '../../components/BrandMark';
import {ConfirmModal} from '../../components/ConfirmModal';
import {ContextHelp} from '../../components/ContextHelp';
import {BillingAmountInput} from '../../components/BillingAmountInput';
import {billingField,FormMessage,SaveActions,saveSettings,settingsUrl,type Version} from './BillingSettingsControls';
import {errorMessage,panel,secondary} from './CompanyPeople';

export type TextFields=Record<string,string>;
type ProfileField={key:string;label:string;type?:'text'|'email'|'tel'|'textarea';optional?:boolean;max?:number};
const businessFields:ProfileField[]=[
  {key:'brand',label:'Trading or brand name',max:150},{key:'legalName',label:'Legal service provider name',max:200},
  {key:'constitution',label:'Business constitution',max:120},{key:'address',label:'Correspondence address',type:'textarea',max:800},
  {key:'email',label:'Business email',type:'email',max:254},{key:'phone',label:'Business telephone',type:'tel',max:35},
  {key:'signatory',label:'Authorized signatory',optional:true,max:150},{key:'designation',label:'Signatory designation',optional:true,max:100},
];
const customerIdentityFields:ProfileField[]=[
  {key:'legalName',label:'Customer legal business name',max:200},{key:'gstin',label:'Customer GSTIN',optional:true,max:15},
];
const customerContactFields:ProfileField[]=[
  {key:'contact',label:'Billing contact name',max:150,optional:true},
  {key:'email',label:'Billing email',type:'email',max:254,optional:true},{key:'phone',label:'Billing telephone',type:'tel',max:35,optional:true},
];

export function BillingTextFields({fields,values,onChange}:{fields:ProfileField[];values:TextFields;onChange:(name:string,value:string)=>void}) {
  return <div className="grid gap-4 md:grid-cols-2">{fields.map(item=>{
    const common={className:billingField,value:values[item.key]??'',required:!item.optional,maxLength:item.max,
      onChange:(event:ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>onChange(item.key,event.target.value)};
    return <label key={item.key} className={item.type==='textarea'?'block font-semibold md:col-span-2':'block min-w-0 font-semibold'}>
      {item.label}{!item.optional && <span aria-hidden="true"> *</span>}
      {item.type==='textarea'?<textarea {...common} rows={3}/>:<input {...common} type={item.type??'text'}/>}
    </label>;
  })}</div>;
}

async function imageBase64(file:File) {
  const bytes=new Uint8Array(await file.arrayBuffer());
  let binary='';
  for (let start=0;start<bytes.length;start+=8192) binary+=String.fromCharCode(...bytes.subarray(start,start+8192));
  return btoa(binary);
}

export function ProfileForm({initial,endpoint,business=false,companyDetails,onDirty}:{
  initial:Version<TextFields>;endpoint:string;business?:boolean;companyDetails?:TextFields;onDirty?:(dirty:boolean)=>void;
}) {
  const initialDraft=initial.values??companyDetails??{};
  const [current,setCurrent]=useState(initial);
  const [draft,setDraft]=useState<TextFields>(initialDraft);
  const [choice,setChoice]=useState<ComponentProps<typeof ImageUpload>['choice']>(null);
  const [imageEpoch,setImageEpoch]=useState(0);
  const [removeLogo,setRemoveLogo]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [confirmReuse,setConfirmReuse]=useState(false);
  const suggested=Object.fromEntries(Object.entries(companyDetails??{}).filter(([,value])=>Boolean(value)));
  const clean=current.values??initialDraft;
  const dirty=Boolean(choice||removeLogo)||Object.keys({...clean,...draft}).some(key=>(clean[key]??'')!==(draft[key]??''));
  useEffect(()=>{onDirty?.(dirty||busy);},[dirty,busy,onDirty]);
  function clearLogoDraft() {
    setChoice(null);setRemoveLogo(false);setImageEpoch(value=>value+1);
  }
  function useCompanyDetails() {setDraft(previous=>({...previous,...suggested}));setConfirmReuse(false);setNotice('Company details copied into the form. Review and save the profile to apply them.');}
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);setError('');setNotice('');
    try {
      const logo=choice?await imageBase64(choice.file):removeLogo?null:undefined;
      const saved=await saveSettings<Version<TextFields>>(endpoint,{expectedRevision:current.revision,values:draft,logo});
      setCurrent(saved);setDraft(saved.values??{});clearLogoDraft();
      if (business && (choice || removeLogo)) refreshBranding();
      setNotice(business?'Business profile saved.':'Customer billing profile saved.');
    } catch (failure) {setError(errorMessage(failure));}
    finally {setBusy(false);}
  }
  const update=(name:string,value:string)=>setDraft(previous=>({...previous,[name]:value}));
  return <section className={panel}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{business?'Business Profile':'Customer billing profile'}</h2>
      {!business && <button className={secondary} type="button" disabled={busy||Object.keys(suggested).length===0} onClick={()=>{
        if (Object.entries(suggested).some(([key,value])=>draft[key] && draft[key]!==value)) setConfirmReuse(true);
        else useCompanyDetails();
      }}>Use company details</button>}
    </div>
    <p className="mt-1 text-sm text-slate-600">{business?'Issuer information for future financial documents.':'Billing details are separate from procurement, delivery sites and employee accounts.'}</p>
    {!current.values && <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
      {business?'This profile is incomplete. Enter the actual billing information.':'Review the suggested company details and enter any independent billing information before saving.'}
    </p>}
    {!business && current.values && !current.values.address && <p className="mt-2 text-sm text-amber-900">Add a verified billing address before issuing financial documents. You can save the available information now.</p>}
    <form className="mt-5 space-y-4" onSubmit={event=>void submit(event)}>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        {business?<BillingTextFields fields={businessFields} values={draft} onChange={update}/>:<>
          <div className="space-y-2"><h3 className="text-sm font-bold text-slate-700">Billing identity</h3>
            <BillingTextFields fields={customerIdentityFields} values={draft} onChange={update}/></div>
          <div className="space-y-2"><h3 className="text-sm font-bold text-slate-700">Billing contact</h3>
            <BillingTextFields fields={customerContactFields} values={draft} onChange={update}/></div>
          <label className="block font-semibold">Billing address<textarea rows={2} maxLength={800} className={billingField}
            value={draft.address??''} onChange={event=>update('address',event.target.value)}/></label>
        </>}
        {business && <>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block font-semibold">GST registration status *
              <select className={billingField} required value={draft.taxStatus??''} onChange={event=>{
                const status=event.target.value;
                setDraft(previous=>({...previous,taxStatus:status,gstin:status==='gst-registered'?previous.gstin??'':''}));
              }}>
                <option value="">Choose actual registration status</option>
                <option value="gst-unregistered">GST unregistered</option><option value="gst-registered">GST registered</option>
              </select>
            </label>
            {draft.taxStatus==='gst-registered' && <label className="block font-semibold">Issuer GSTIN *<input className={billingField} required maxLength={15}
              value={draft.gstin??''} onChange={event=>update('gstin',event.target.value)}/></label>}
          </div>
          <p className="text-sm text-slate-600">This records the issuer’s actual status. GST charging requires the approved accounting review and a later implementation.</p>
          <ImageUpload key={imageEpoch} label="Business logo" savedUrl={current.logoDigest?settingsUrl+'/logo/'+current.logoDigest:undefined}
            choice={choice} removed={removeLogo} onChange={setChoice} onRemove={setRemoveLogo}/>
        </>}
      </fieldset>
      <FormMessage error={error} notice={notice}/>
      <SaveActions busy={busy} label="Save profile" onCancel={()=>{setDraft(clean);clearLogoDraft();setError('');setNotice('');}}/>
    </form>
    <ConfirmModal isOpen={confirmReuse} title="Use company details" message="Copy available company details into this form. This can replace the legal name, GSTIN, email or telephone currently entered. The saved profile changes only when you save."
      confirmText="Copy company details" onConfirm={useCompanyDetails} onCancel={()=>setConfirmReuse(false)}/>
  </section>;
}

export type Policy={
  unpaidAuctionLimit:number|null;payLaterDays:number|null;cancellationCutoffMinutes:number|null;verificationGraceMinutes:number|null;
  proposedFeePaise?:number|null;quotationValidityDays?:number;reminderDays?:number[];
};
const numericPolicyFields=[
  {id:'unpaidAuctionLimit',label:'Unpaid auction limit',help:'Company-wide maximum of authorized pay-later auctions with an outstanding balance. An authorization reserves a slot, including before bidding starts.'},
  {id:'payLaterDays',label:'Pay-later deadline (days)',help:'Days from quotation acceptance to the payment due date for an authorized pay-later auction.'},
  {id:'cancellationCutoffMinutes',label:'Cancellation cutoff (minutes)',help:'Minimum time before the approved auction start for a buyer to cancel through self-service under the applicable policy.'},
  {id:'verificationGraceMinutes',label:'Pending Payment Verification Grace (minutes)',help:'Default 24 hours (1,440 minutes). A qualifying first payment reference submitted by the original due date may receive this verification window after that deadline. Repeat claims cannot extend it. Bank credit still needs manual verification. Grace provides no credit or auction unlock. Payment and pay-later enforcement will follow in later phases.'},
] as const;

function feeText(value:number|null|undefined) {
  if (value==null) return '';
  const amount=BigInt(value);
  return String(amount/100n)+'.'+String(amount%100n).padStart(2,'0');
}
function feePaise(text:string) {
  if (!text.trim()) return null;
  const match=/^(\d{1,14})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new Error('Enter an ungrouped rupee amount with up to two decimal places.');
  const amount=BigInt(match[1])*100n+BigInt((match[2]??'').padEnd(2,'0'));
  if (amount<=0n || amount>BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Enter a positive service fee within the supported range.');
  return Number(amount);
}
function policyDraft(policy:Policy|null):TextFields {
  return {...Object.fromEntries(numericPolicyFields.map(item=>[item.id,String(policy?.[item.id]??'')])),
    fee:feeText(policy?.proposedFeePaise),quotationValidityDays:String(policy?.quotationValidityDays??''),
    reminderDays:policy?.reminderDays?.join(', ')??''};
}

export function PolicyForm({initial,endpoint,defaults,onSaved}:{initial:Version<Policy>;endpoint:string;defaults?:Policy;onSaved?:(policy:Policy)=>void}) {
  const fieldId=useId();
  const company=Boolean(defaults);
  const [current,setCurrent]=useState(initial);
  const [draft,setDraft]=useState(()=>policyDraft(initial.values));
  const [busy,setBusy]=useState(false), [error,setError]=useState(''), [notice,setNotice]=useState('');
  function change(name:string,value:string) {setDraft(state=>({...state,[name]:value}));}
  async function submit(event:FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);setError('');setNotice('');
    try {
      const values:Record<string,unknown>=Object.fromEntries(numericPolicyFields.map(item=>[item.id,draft[item.id]===''?null:Number(draft[item.id])]));
      if (!company) {
        values.proposedFeePaise=feePaise(draft.fee);
        values.quotationValidityDays=Number(draft.quotationValidityDays);
        const parts=draft.reminderDays.trim()?draft.reminderDays.split(',').map(value=>value.trim()):[];
        if (parts.some(value=>!/^\d+$/.test(value))) throw new Error('Use comma-separated whole days for reminders.');
        values.reminderDays=parts.map(Number);
      }
      const saved=await saveSettings<Version<Policy>>(endpoint,{expectedRevision:current.revision,values});
      setCurrent(saved);setDraft(policyDraft(saved.values));setNotice('Billing policy settings saved.');
      if (saved.values) onSaved?.(saved.values);
    } catch (failure) {setError(errorMessage(failure));}
    finally {setBusy(false);}
  }
  return <section className={panel}>
    <h2 className="text-lg font-bold">{company?'Company policy overrides':'Global billing policies'}</h2>
    <p className="mt-1 text-sm text-slate-600">{company?'Leave an override blank to inherit the global setting.':'These defaults apply prospectively. A proposed fee can prefill a future offer and is separate from a company agreement.'}</p>
    <form className="mt-5 space-y-4" onSubmit={event=>void submit(event)}>
      <fieldset disabled={busy} className="grid min-w-0 gap-4 md:grid-cols-2">
        {!company && <>
          <label className="block font-semibold">Default service fee (₹)
            <BillingAmountInput className={billingField} value={draft.fee} onValueChange={value=>change('fee',value)} placeholder="Unset"/>
          </label>
          <label className="block font-semibold">Quotation validity (days) *
            <ProcurementNumberInput className={billingField} required min={1} step={1} value={draft.quotationValidityDays}
              onValueChange={value=>change('quotationValidityDays',value)}/>
          </label>
        </>}
        {numericPolicyFields.map(item=><div className="block font-semibold" key={item.id}>
          <div className="flex items-center"><label htmlFor={fieldId+item.id}>{item.label}{!company && item.id!=='payLaterDays' && ' *'}</label>
            <ContextHelp term={item.label}>{item.help}</ContextHelp></div>
          <ProcurementNumberInput id={fieldId+item.id} className={billingField} min={0} step={1} value={draft[item.id]}
            required={!company && item.id!=='payLaterDays'} onValueChange={value=>change(item.id,value)}
            placeholder={defaults?('Inherit '+(defaults[item.id]??'unset')):'Unset'}/>
          {defaults && <span className="mt-1 block text-xs font-normal text-slate-600">Inherited value: {defaults[item.id]??'Unset'}</span>}
        </div>)}
        {!company && <label className="block font-semibold">Reminder offsets (days before due)
          <input className={billingField} value={draft.reminderDays} onChange={event=>change('reminderDays',event.target.value)} placeholder="3, 1"/>
          <span className="mt-1 block text-xs font-normal text-slate-600">Separate day counts with commas. Overdue notices remain part of the policy.</span>
        </label>}
      </fieldset>
      <FormMessage error={error} notice={notice}/>
      <SaveActions busy={busy} onCancel={()=>{setDraft(policyDraft(current.values));setError('');setNotice('');}}/>
    </form>
  </section>;
}
