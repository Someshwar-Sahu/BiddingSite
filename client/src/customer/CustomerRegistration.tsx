import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {passwordHint,passwordIssue} from '../../../src/customer-password';
import {useLoginChallenge} from '../components/LoginChallenge';

const input='mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2.5 text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';
const button='inline-flex justify-center rounded-lg bg-[#1e2238] px-5 py-3 font-bold text-white hover:bg-slate-800 disabled:opacity-50';
const alert='rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800';

function BuyerCard({title,summary,children,wide=false}: {title:string;summary:string;children:ReactNode;wide?:boolean}) {
  return <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4 sm:p-8">
    <section className={`w-full ${wide?'max-w-2xl':'max-w-md'} space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-lg sm:p-6`}>
      <header className="space-y-2 text-center">
        <a href="/" className="inline-flex rounded-lg bg-[#1e2238] px-4 py-2 text-sm font-black tracking-wider text-blue-400" aria-label="NexTrade Auctions home">NTA</a>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        <p className="text-sm text-slate-600">{summary}</p>
      </header>
      {children}
    </section>
  </main>;
}

async function post(path:string,body:unknown,headers:Record<string,string>={}) {
  const response=await fetch('/api/customer/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  const result=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.error || 'Unable to complete the request. Try again.');
  return result;
}

export function CustomerRegistration() {
  const challenge=useLoginChallenge('customer_registration');
  const [feedback,setFeedback]=useState('');
  function check(data:FormData){
    return passwordIssue(data.get('password'),{email:String(data.get('email')||''),company:String(data.get('company_name')||''),name:String(data.get('applicant_name')||'')});
  }
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [show,setShow]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!challenge.ready||busy)return;
    const fields=new FormData(event.currentTarget);
    const issue=check(fields);
    if(issue){setError(issue);return;}
    const data=Object.fromEntries(fields);
    if (data.password!==data.confirm_password) {setError('Passwords must match.');return;}
    setError('');setBusy(true);
    try {setStatus((await post('registration-requests',data,challenge.headers)).message);}
    catch(error) {challenge.retry();setError(error instanceof Error?error.message:'Unable to submit your registration.');}
    finally {setBusy(false);}
  }
  return <BuyerCard wide title="Request a corporate customer account" summary="Verify your work email and obtain NexTrade Operations approval to access procurement.">
    {error && <p className={alert} role="alert">{error}</p>}
    {status?<p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">{status}</p>:
      <form onSubmit={submit} onInput={e=>{
        const data=new FormData(e.currentTarget);
        setFeedback(data.get('password')?check(data):'');
        setError('');
      }} className="space-y-4 text-sm font-medium text-slate-800">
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
          <label>Password<input name="password" type={show?'text':'password'} className={input} autoComplete="new-password" aria-describedby="registration-password-hint" required /></label>
          <label>Confirm password<input name="confirm_password" type={show?'text':'password'} className={input} autoComplete="new-password" required /></label>
          <p id="registration-password-hint" className="text-slate-600">{passwordHint}<span aria-live="polite" className="block text-amber-800">{feedback}</span></p>
          <button type="button" className="justify-self-start rounded text-blue-800 focus-visible:ring-2 sm:justify-self-end" aria-pressed={show} onClick={()=>setShow(!show)}>{show?'Hide passwords':'Show passwords'}</button>
        </fieldset>
        {challenge.widget}
        <button type="submit" className={`${button} w-full sm:w-auto`} disabled={busy||!challenge.ready}>{busy?'Submitting…':'Submit Registration Request'}</button>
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
  const challenge=useLoginChallenge('customer_login',account===null);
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
    if(path==='login'&&!challenge.ready)return;
    setBusy(true);setError('');setNotice('');
    try {
      const result=await post(path,body,path==='login'?challenge.headers:{});
      if (path==='logout') {window.location.assign('/customer/login');return;}
      if (path==='login' && result.redirect==='/customer/dashboard') {window.location.assign(result.redirect);return;}
      await refresh();setNotice(message);
    } catch(error) {setError(error instanceof Error?error.message:'Unable to complete the request.');}
    finally {if(path==='login')challenge.retry();setBusy(false);}
  }
  const [title,summary]=account?headings[account.state]??['Registration status','Contact NexTrade Operations for help.']:
    ['Verify your work email','Sign in with your registration password to continue.'];
  const needsEmail=account?.state==='email_pending'||account?.state==='approved_email_pending';
  return <BuyerCard title={title} summary={summary}>
    {error && <p className={alert} role="alert">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
    {account===undefined?<p role="status" className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">Loading registration status…</p>:account===null?
      <form className="space-y-4 text-sm" onSubmit={event=>{event.preventDefault();void act('login',Object.fromEntries(new FormData(event.currentTarget)));}}>
        <label className="block">Work email<input name="email" type="email" autoComplete="username" className={input} required /></label>
        <label className="block">Password<input name="password" type="password" autoComplete="current-password" className={input} required /></label>
        {challenge.widget}
        <button className={button} disabled={busy||!challenge.ready}>Sign in</button>
      </form>:<div className="space-y-4 text-sm">
        <p className="break-words rounded-lg bg-slate-50 p-3 text-slate-700">{account.email}</p>
        {needsEmail && token && <button type="button" className={button} disabled={busy} onClick={()=>void act('registration-verification',{token},'Work email verified.')}>Confirm email address</button>}
        {needsEmail && <button type="button" className="block rounded-lg border border-slate-300 px-4 py-2 font-semibold text-blue-800" disabled={busy} onClick={()=>void act('registration-verification/resend',{},'Verification email sent. Check your inbox.')}>Resend verification email</button>}
        {account.state==='active' && <a href="/customer/login" className={button}>Sign in to the buyer workspace</a>}
        <button type="button" className="block font-semibold text-slate-700 hover:underline" disabled={busy} onClick={()=>void act('logout')}>Sign out</button>
      </div>}
  </BuyerCard>;
}
