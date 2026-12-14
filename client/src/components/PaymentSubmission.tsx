import {useId,useRef,useState,type FormEvent} from 'react';
import {BillingAmountInput} from './BillingAmountInput';
import {ContextHelp} from './ContextHelp';

export const paymentField='block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
export const paymentButton='inline-block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50';
export const paymentPrimary='rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const inr=new Intl.NumberFormat('en-IN');
export function paymentMoney(paise:number|string) {
  const value=BigInt(paise);
  return '₹'+inr.format(value/100n)+'.'+String(value%100n).padStart(2,'0');
}

export async function paymentJson<T>(url:string,options?:RequestInit):Promise<T> {
  const response=await fetch(url,options);
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(data?.error??'This payment action is unavailable. Please try again.');
  return data as T;
}

export function ReceivingBank({bank}:{bank:Record<string,string>}) {
  return <section className="rounded-lg border bg-slate-50 p-3" aria-label="Receiving bank instructions">
    <h3 className="font-semibold">Receiving bank instructions</h3>
    <dl className="mt-1 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {[['Beneficiary','holder'],['Bank','bankName'],['Account number','accountNumber'],['IFSC','ifsc'],['Branch','branch']].map(([label,key])=>
        bank[key]&&<div key={key}><dt className="text-slate-600">{label}</dt><dd className="break-words font-medium">{bank[key]}</dd></div>)}
    </dl>
  </section>;
}

export function PaymentSubmission({send,finance=false,onSubmitted}:{send:(payload:Record<string,unknown>)=>Promise<unknown>;
  finance?:boolean;onSubmitted:()=>void}) {
  const [amount,setAmount]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const attempt=useRef<{key:string;contents:string}|null>(null);
  const referenceId=useId();
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    const contents=JSON.stringify(fields);
    if (attempt.current?.contents!==contents) attempt.current={key:crypto.randomUUID(),contents};
    setBusy(true);setError('');
    try {
      await send({...fields,operationId:attempt.current.key});
      onSubmitted();
    } catch (failure) {setError(failure instanceof Error?failure.message:'Could not submit the payment reference.');}
    finally {setBusy(false);}
  }
  return <form onSubmit={event=>void submit(event)} className="space-y-3 rounded-lg border border-slate-200 bg-surface p-4">
    <h3 className="font-semibold">Submit a payment reference</h3>
    <p className="text-sm text-slate-600">Submit the reference after transferring funds. NexTrade will check the actual bank credit.</p>
    <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
      <div><label htmlFor={referenceId} className="font-medium">Payment reference (UTR)</label>
        <ContextHelp term="UTR">A transaction reference your bank provides after a transfer. Include leading zeros.</ContextHelp>
        <input id={referenceId} name="reference" className={paymentField} required maxLength={80}/></div>
      <label>Reported transfer amount (INR)<BillingAmountInput name="amount" className={paymentField} required
        value={amount} onValueChange={setAmount}/></label>
      <label>Transfer date<input className={paymentField} name="transferDate" type="date" required/></label>
      <label>Transfer method<select className={paymentField} name="method" required defaultValue="">
        <option value="" disabled>Choose a method</option>
        {['NEFT','RTGS','IMPS','UPI','Other'].map(method=><option key={method}>{method}</option>)}
      </select></label>
      {finance&&<label className="sm:col-span-2">Finance email (optional)<input className={paymentField} type="email" name="financeEmail" maxLength={254}/></label>}
    </fieldset>
    {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
    <button type="submit" className={paymentPrimary} disabled={busy}>{busy?'Submitting…':'Submit for verification'}</button>
  </form>;
}
