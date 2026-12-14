import {useEffect,useRef,useState,type ReactNode} from 'react';
import {AmendmentDialog} from '../../components/AmendmentDetails';
import {tenderTimeLabel} from '../../types/tender-schedule';
import {field,primary,secondary} from './CompanyPeople';
export const settingsUrl='/api/admin/billing/settings';
export const billingField=field+' min-h-12 text-sm';
export type Version<T>={revision:number;values:T|null;logoDigest:string|null};
export type PinStatus={configured:boolean;lockedUntil:number|null};

class SettingsResponseError extends Error {
  constructor(message:string,readonly code?:string,readonly lockedUntil?:number) { super(message); }
}

export async function settingsRequest<T>(url:string,init?:RequestInit):Promise<T> {
  const response=await fetch(url,init);
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new SettingsResponseError(data?.error || 'Unable to complete this request.',data?.code,data?.lockedUntil);
  return data as T;
}

export const saveSettings=<T,>(url:string,payload:unknown)=>settingsRequest<T>(url,{
  method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
});

export function useSettings<T>(url:string) {
  const [request,setRequest]=useState<{url:string;data:T|null;error:string}|null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if (!url) return;
    const controller=new AbortController();
    settingsRequest<T>(url,{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) setRequest({url,data,error:''});})
      .catch(error=>{if (!controller.signal.aborted) setRequest({url,data:null,error:error.message});});
    return ()=>controller.abort();
  },[url,attempt]);
  const current=request?.url===url ? request : null;
  return {data:current?.data??null,error:current?.error??'',loading:!!url&&!current,
    reload:()=>{setRequest(null);setAttempt(value=>value+1);}};
}

export function SaveActions({busy,onCancel,label='Save changes',disabled=false}:{
  busy:boolean;onCancel:()=>void;label?:string;disabled?:boolean;
}) {
  return <div className="flex flex-wrap justify-end gap-2">
    <button type="button" className={secondary} onClick={onCancel} disabled={busy}>Discard changes</button>
    <button type="submit" className={primary} disabled={busy||disabled}>{busy?'Saving…':label}</button>
  </div>;
}

export function FormMessage({error,notice}:{error:string;notice?:string}) {
  return <>{error && <p role="alert" className="break-words rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}</>;
}

export function ProtectedBillingDialog({title,children,onCancel,onConfirm,onSecurity}:{
  title:string;children:ReactNode;onCancel:()=>void;onConfirm:(pin:string,operationId:string)=>Promise<void>;onSecurity:()=>void;
}) {
  const pinInput=useRef<HTMLInputElement>(null);
  const [valid,setValid]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [lock,setLock]=useState<number|null>(null);
  const [needsSetup,setNeedsSetup]=useState(false);
  const [operationId]=useState(()=>crypto.randomUUID());
  const submitting=useRef(false);
  useEffect(()=>{
    if (!lock) return;
    const timeout=window.setTimeout(()=>{setLock(null);setError('');},Math.max(0,lock-Date.now()));
    return ()=>window.clearTimeout(timeout);
  },[lock]);
  async function confirm() {
    const pin=pinInput.current?.value??'';
    if (submitting.current || lock || !/^\d{6,8}$/.test(pin)) return;
    submitting.current=true;
    setBusy(true);setError('');
    try { await onConfirm(pin,operationId); }
    catch (failure) {
      setError(failure instanceof Error?failure.message:'Unable to complete the protected action.');
      if (failure instanceof SettingsResponseError) {
        setLock(failure.lockedUntil??null);
        setNeedsSetup(failure.code==='pin_setup_required');
      }
    } finally {if (pinInput.current) pinInput.current.value='';setValid(false);submitting.current=false;setBusy(false);}
  }
  return <AmendmentDialog title={title} onClose={onCancel} canClose={!busy}>
    {children}
    <label className="block font-semibold">Security PIN
      <input className={billingField} type="password" autoComplete="off" inputMode="numeric" maxLength={8}
        ref={pinInput} disabled={busy||!!lock||needsSetup} onInput={event=>setValid(/^\d{6,8}$/.test(event.currentTarget.value))}
        onKeyDown={event=>{if(event.key==='Enter') event.preventDefault();}}/>
    </label>
    <FormMessage error={error}/>
    {lock && <p role="status">Locked until {tenderTimeLabel(new Date(lock).toISOString())}.</p>}
    <button type="button" className="font-semibold text-blue-800 underline" disabled={busy} onClick={()=>{onCancel();onSecurity();}}>
      {needsSetup?'Set up Security PIN':'Security PIN setup or reset'}
    </button>
    <div className="flex flex-wrap justify-end gap-2">
      <button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancel</button>
      <button type="button" className={primary} disabled={busy||!!lock||needsSetup||!valid} onClick={()=>void confirm()}>
        {busy?'Confirming…':'Confirm protected change'}
      </button>
    </div>
  </AmendmentDialog>;
}
