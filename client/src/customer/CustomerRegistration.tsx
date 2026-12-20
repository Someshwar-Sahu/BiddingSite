import { BrandMark } from '../components/BrandMark';
import { LegalLinks } from '../components/SupportPages';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

const input='mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
const button='inline-flex justify-center rounded-lg bg-navy px-5 py-3 font-bold text-white hover:bg-slate-800 disabled:opacity-50';
const alert='rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800';

function BuyerCard({title,summary,children,wide=false}: {title:string;summary:string;children:ReactNode;wide?:boolean}) {
  return <main className="flex min-h-screen items-center justify-center bg-app p-4 sm:p-8">
    <section className={`w-full ${wide?'max-w-2xl':'max-w-md'} space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg sm:p-6`}>
      <header className="space-y-2 text-center">
        <a href="/" aria-label="NexTrade Auctions home"><BrandMark/></a>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        <p className="text-sm text-slate-600">{summary}</p>
      </header>
      {children}
      <LegalLinks realm="customer" newTab/>
    </section>
  </main>;
}

async function post(path:string,body:unknown) {
  const response=await fetch('/api/customer/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error || 'Unable to complete the request. Try again.');
  return result;
}

export function CustomerRegistration() {
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [show,setShow]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    if (data.password!==data.confirm_password) {setError('Passwords must match.');return;}
    setError('');setBusy(true);
    try {setStatus((await post('registration-requests',data)).message);}
    catch(error) {setError(error instanceof Error?error.message:'Unable to submit your registration.');}
    finally {
      for (const input of form.querySelectorAll<HTMLInputElement>('input[name="password"],input[name="confirm_password"]')) input.value='';
      setBusy(false);
    }
  }
  return <BuyerCard wide title="Request a corporate buyer account" summary="Verify your work email and obtain NexTrade Operations approval to access procurement.">
    {error && <p className={alert} role="alert">{error}</p>}
    {status?<p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{status}</p>:
      <form onSubmit={submit} className="space-y-4 text-sm font-medium text-slate-800">
        <fieldset disabled={busy} className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <legend className="px-2 font-bold text-slate-900">Company information</legend>
          <label>Company name<input name="company_name" autoComplete="organization" className={input} maxLength={160} required /></label>
          <label>GSTIN (optional)<input name="gstin" className={input} maxLength={15} /></label>
        </fieldset>
        <fieldset disabled={busy} className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <legend className="px-2 font-bold text-slate-900">Applicant information</legend>
          <label>Your full name<input name="applicant_name" className={input} autoComplete="name" maxLength={120} required /></label>
          <label>Work email<input name="email" type="email" className={input} autoComplete="email" maxLength={254} required /></label>
          <label>Phone (optional)<input name="phone" type="tel" className={input} autoComplete="tel" maxLength={40} /></label>
        </fieldset>
        <fieldset disabled={busy} className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <legend className="px-2 font-bold text-slate-900">Account security</legend>
          <label>Password<input name="password" type={show?'text':'password'} className={input} autoComplete="new-password" minLength={8} maxLength={128} aria-describedby="registration-password-hint" required /></label>
          <label>Confirm password<input name="confirm_password" type={show?'text':'password'} className={input} autoComplete="new-password" minLength={8} maxLength={128} required /></label>
          <p id="registration-password-hint" className="text-slate-600">Use 8–128 characters.</p>
          <button type="button" className="justify-self-start rounded text-blue-800 focus-visible:ring-2 sm:justify-self-end" aria-pressed={show} onClick={()=>setShow(!show)}>{show?'Hide passwords':'Show passwords'}</button>
        </fieldset>
        <button type="submit" className={`${button} w-full sm:w-auto`} disabled={busy}>{busy?'Submitting…':'Submit Registration Request'}</button>
      </form>}
    <a href="/customer/login" className="inline-flex rounded text-sm font-semibold text-blue-800 hover:underline">Sign in to check registration status</a>
  </BuyerCard>;
}

const headings:Record<string,[string,string]>={
  email_pending:['Email verification pending','Open the verification link sent to your work email. Procurement access requires verification and Admin approval.'],
  approved_email_pending:['Approved · email verification required','NexTrade Operations approved your request. Verify your email before accessing the buyer workspace.'],
  under_review:['Registration under review','Your work email is verified. NexTrade Operations is reviewing your company membership. Procurement access is unavailable while review is pending.'],
  rejected:['Registration declined','Your request was declined. Contact NexTrade Operations if you need help.'],
  deactivated:['Account deactivated','Contact NexTrade Operations about restoring access.'],
  active:['Buyer account ready','Sign in with the password you created during registration to open the buyer workspace.'],
};

export function CustomerRegistrationStatus({verification=false}: {verification?:boolean}) {
  const [token]=useState(()=>verification?window.location.hash.slice(1):'');
  const [account,setAccount]=useState<{state:string;email:string}|null>();
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false);
  async function refresh() {
    const response=await fetch('/api/customer/registration-status');
    if (response.status===401) {setAccount(null);return;}
    if (!response.ok) throw new Error('Unable to load your registration status.');
    setAccount(await response.json());
  }
  useEffect(()=>{
    if (token) window.history.replaceState(null,'',window.location.pathname);
    void refresh().catch(()=>{setAccount(null);setError('Unable to load your registration status. Try again.');});
  },[token]);
  async function act(path:string,body:unknown={},message='') {
    setBusy(true);setError('');setNotice('');
    try {
      const result=await post(path,body);
      if (path==='logout') {window.location.assign('/customer/login');return;}
      if (path==='login' && result.redirect==='/customer/dashboard') {window.location.assign(result.redirect);return;}
      await refresh();setNotice(message);
    } catch(error) {setError(error instanceof Error?error.message:'Unable to complete the request.');}
    finally {setBusy(false);}
  }
  const [title,summary]=account?headings[account.state]??['Registration status','Contact NexTrade Operations for help.']:
    ['Verify your work email','Sign in with your registration password to continue.'];
  const needsEmail=account?.state==='email_pending'||account?.state==='approved_email_pending';
  return <BuyerCard title={title} summary={summary}>
    {error && <p className={alert} role="alert">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
    {account===undefined?<p role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">Loading registration status…</p>:account===null?
      <form className="space-y-4 text-sm" onSubmit={event=>{
        event.preventDefault();
        const form=event.currentTarget,payload=Object.fromEntries(new FormData(form));
        void act('login',payload).finally(()=>{const password=form.querySelector<HTMLInputElement>('[name="password"]');if (password) password.value='';});
      }}>
        <label className="block">Work email<input name="email" type="email" autoComplete="username" className={input} required /></label>
        <label className="block">Password<input name="password" type="password" autoComplete="current-password" className={input} required /></label>
        <button className={button} disabled={busy}>Sign in</button>
      </form>:<div className="space-y-4 text-sm">
        <p className="break-words rounded-lg bg-slate-50 p-3 text-slate-700">{account.email}</p>
        {needsEmail && token && <button type="button" className={button} disabled={busy} onClick={()=>void act('registration-verification',{token},'Work email verified.')}>Confirm email address</button>}
        {needsEmail && <button type="button" className="block rounded-lg border border-slate-300 px-4 py-2 font-semibold text-blue-800" disabled={busy} onClick={()=>void act('registration-verification/resend',{},'Verification email sent. Check your inbox.')}>Resend verification email</button>}
        {account.state==='active' && <a href="/customer/login" className={button}>Sign in to the buyer workspace</a>}
        <button type="button" className="block font-semibold text-slate-700 hover:underline" disabled={busy} onClick={()=>void act('logout')}>Sign out</button>
      </div>}
  </BuyerCard>;
}
