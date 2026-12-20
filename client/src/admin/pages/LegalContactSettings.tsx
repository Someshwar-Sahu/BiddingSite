import {useState,type FormEvent} from 'react';
import {billingField,FormMessage,SaveActions,saveSettings,settingsUrl,useSettings} from './BillingSettingsControls';
import {secondary} from './CompanyPeople';

type ContactDraft={revision:number;values:Record<string,string>};
const fields=[['tradeName','Trade name',150],['legalName','Operator legal name',200],['constitution','Business constitution',180],['address','Official business correspondence address',800],['supportEmail','Public support email',254],['privacyEmail','Privacy contact email',254],['grievanceName','Designated grievance contact name',150],['grievanceEmail','Grievance email',254],['grievancePhone','Grievance telephone (if applicable)',35]] as const;

function ContactForm({initial}:{initial:ContactDraft}) {
  const [saved,setSaved]=useState(initial);
  const [draft,setDraft]=useState(initial.values);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function submit(event:FormEvent) {
    event.preventDefault();if(busy)return;
    setBusy(true);setError('');setNotice('');
    try {
      const next=await saveSettings<ContactDraft>(settingsUrl+'/legal-contact',{expectedRevision:saved.revision,values:draft});
      setSaved(next);setDraft(next.values);setNotice('Private legal contact draft saved.');
    } catch(failure) {setError(failure instanceof Error?failure.message:'Unable to save legal contact draft.');}
    finally {setBusy(false);}
  }
  return <section className="space-y-4 rounded-xl border border-slate-300 bg-surface p-4 sm:p-6"><h2 className="text-xl font-bold">Legal and privacy contact details</h2>
    <p className="text-sm text-slate-700">Prepare the identity and contact particulars for professional review. This form is private to Admin. Saving does not publish the details or change the accepted legal documents. Enter only information approved for eventual public use. Keep email account passwords and SMTP credentials out of these fields.</p>
    <p className="text-sm font-medium text-amber-900">Publication pending. Confirm the operator’s legal identity, address, support and designated grievance particulars before approving a new legal document version.</p>
    <form className="space-y-4" onSubmit={submit}>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">{fields.map(([key,label,max])=><label key={key} className={'block min-w-0 text-sm font-semibold '+(key==='address'?'sm:col-span-2':'')}>{label}
        {key==='address'?<textarea className={billingField+' mt-1 w-full'} maxLength={max} rows={3} value={draft[key]??''} onChange={event=>setDraft({...draft,[key]:event.target.value})}/>:
          <input className={billingField+' mt-1 w-full'} type={key.endsWith('Email')?'email':key==='grievancePhone'?'tel':'text'} maxLength={max} value={draft[key]??''} onChange={event=>setDraft({...draft,[key]:event.target.value})}/>}
      </label>)}</fieldset>
      <button type="button" className={secondary} disabled={busy||!draft.supportEmail} onClick={()=>setDraft({...draft,privacyEmail:draft.supportEmail,grievanceEmail:draft.supportEmail})}>Use support email for privacy and grievances</button>
      <FormMessage error={error} notice={notice}/>
      <SaveActions busy={busy} label="Save private draft" onCancel={()=>{setDraft(saved.values);setError('');setNotice('');}}/>
    </form>
  </section>;
}

export function LegalContactSettings() {
  const {data,error,loading,reload}=useSettings<ContactDraft>(settingsUrl+'/legal-contact');
  return loading?<p role="status">Loading legal contact draft…</p>:error?<><FormMessage error={error}/><button type="button" className={secondary} onClick={reload}>Retry</button></>:data?<ContactForm initial={data}/>:null;
}
