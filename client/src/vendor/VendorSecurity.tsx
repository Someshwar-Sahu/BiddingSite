import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
const actionClass='inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-100';
const primaryClass='inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800';
function AccountBadge({children,tone}:{children:React.ReactNode;tone?:string}) {
  return <span className={'rounded-full px-3 py-1 text-xs font-semibold '+(tone==='attention'?'bg-amber-100 text-amber-900':tone==='success'?'bg-emerald-100 text-emerald-900':'bg-slate-100 text-slate-800')}>{children}</span>
}

const base='/api/vendor/security';
const input='mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-700';
const panel='rounded-xl border border-slate-200 bg-white text-slate-900'+' space-y-4 bg-white p-4 sm:p-6';
const incoming=/^#([\w-]{43})$/.exec(window.location.hash)?.[1];
if (incoming&&['/vendor/reset-pin','/vendor/verify-recovery-email'].includes(window.location.pathname))
  window.history.replaceState(null,'',window.location.pathname);

async function call<T>(path:string,body?:Record<string,FormDataEntryValue>) {
  const response=await fetch(base+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  if (response.status===401&&path!=='/recovery/reset') throw new Error('Sign in to your supplier account and try again.');
  const data=await response.json();
  if (!response.ok) throw new Error(data.error||'Unable to complete the security request.');
  return data as T;
}

function PinFields({current=false}:{current?:boolean}) {
  return <>
    {current&&<label className="block text-sm font-medium">Current PIN or access password
      <input type="password" name="currentPin" autoComplete="current-password" className={input} required/>
    </label>}
    <label className="block text-sm font-medium">New PIN or access password
      <input type="password" name="pin" autoComplete="new-password" minLength={6} className={input} required/>
    </label>
    <label className="block text-sm font-medium">Confirm new credential
      <input type="password" name="confirmPin" autoComplete="new-password" minLength={6} className={input} required/>
    </label>
    <p className="text-sm text-slate-700">Use at least six characters.</p>
    <aside aria-label="Session sign-out" className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-sm">
      <p className="font-semibold">All supplier sessions will be signed out</p>
      <p>This includes active bidding sessions. Sign in again with your new PIN to regain access.</p>
    </aside>
  </>;
}

function SecurityForm({children,label,path,onSuccess,token,heading}:{children:ReactNode;label:string;path:string;heading?:ReactNode;
  onSuccess:(data:{message?:string})=>void;token?:string}) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form=event.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    inFlight.current=true;setBusy(true);setError('');
    try {
      if (data.pin!==data.confirmPin) throw new Error('The new credentials must match.');
      onSuccess(await call(path,token?{...data,token}:data));
    } catch (failure) {setError((failure as Error).message);}
    finally {
      for (const field of form.querySelectorAll<HTMLInputElement>('input[type="password"]')) field.value='';
      inFlight.current=false;setBusy(false);
    }
  }
  return <form className={panel+' min-w-0'} onSubmit={event=>void submit(event)}>
    {heading}
    <fieldset disabled={busy} className="min-w-0 space-y-4">{children}</fieldset>
    {error&&<p role="alert" className="text-sm font-medium text-red-800">{error}</p>}
    <button className={primaryClass+' disabled:opacity-70'} disabled={busy} type="submit">{busy?'Submitting…':label}</button>
  </form>;
}

function SecurityPage({title,description,children,account=false,wide=false}:{title:string;description?:string;children:ReactNode;account?:boolean;wide?:boolean}) {
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <header className="bg-slate-900 text-white"><div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 p-4">
      <a href={account?'/vendor/dashboard':'/'} className="flex items-center gap-2 font-semibold">NexTrade · Supplier Hub</a>
      <a href={account?'/vendor/dashboard':'/vendor/login'} className="rounded-md px-3 py-2 text-sm font-semibold hover:bg-slate-800">{account?'Back to auctions':'Back to sign in'}</a>
    </div></header>
    <main className={'mx-auto w-full space-y-5 p-4 sm:px-6 sm:py-8 '+(wide?'max-w-5xl':'max-w-xl')}>
      <div><h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        {description&&<p className="mt-2 max-w-prose text-sm text-slate-700">{description}</p>}</div>{children}
    </main>
  </div>;
}

function SignedOut({text}:{text:string}) {
  return <section className={panel}><p role="status">{text}</p><a className={primaryClass} href="/vendor/login">Sign in with your new PIN</a></section>;
}

export function VendorAccount() {
  const [account,setAccount]=useState<{company:string;email:string;emailVerified:boolean}>();
  const [error,setError]=useState('');
  const [changed,setChanged]=useState(false);
  const [notice,setNotice]=useState('');
  const [sending,setSending]=useState(false);
  useEffect(()=>{
    let active=true;
    call<NonNullable<typeof account>>('').then(data=>{if(active)setAccount(data);}).catch(failure=>{if(active)setError(failure.message);});
    return ()=>{active=false;};
  },[]);
  async function verifyEmail() {
    setSending(true);setNotice('');setError('');
    try {setNotice((await call<{message:string}>('/request-email-verification',{})).message);}
    catch(failure) {setError((failure as Error).message);}
    finally {setSending(false);}
  }
  return <SecurityPage account={!changed} wide={!changed} title="Account and security" description="Review your supplier profile, check recovery access and manage your sign-in PIN.">
    {changed?<SignedOut text="Your PIN changed and previous sessions were signed out."/>:<>
      {error&&<p role="alert" className="text-red-800">{error}</p>}
      {!account&&!error&&<p role="status">Loading account settings…</p>}
      {account&&<div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className={panel} aria-label="Supplier identity">
          <h2 className="text-lg font-bold">Supplier profile</h2>
          <dl className="space-y-3 text-sm"><div><dt className="text-slate-600">Supplier</dt><dd className="break-words font-semibold">{account.company}</dd></div>
            <div><dt className="text-slate-600">Registered email</dt><dd className="break-all font-semibold">{account.email}</dd></div></dl>
          <div className="flex flex-wrap gap-2"><AccountBadge>PIN configured</AccountBadge>
            <AccountBadge tone={account.emailVerified?'success':'attention'}>{account.emailVerified?'Recovery email verified':'Recovery email needs verification'}</AccountBadge></div>
          {account.emailVerified&&<p className="text-sm text-slate-700">You can use this address to reset your PIN if you forget it.</p>}
          {!account.emailVerified&&<>
            <p className="text-sm text-slate-700">Verify this registered address while signed in so it can be used if you forget your PIN.</p>
            <button type="button" className={actionClass} disabled={sending} onClick={()=>void verifyEmail()}>{sending?'Sending…':'Verify recovery email'}</button>
          </>}
          {notice&&<p role="status" className="text-sm">{notice}</p>}
        </section>
        <SecurityForm label="Change PIN" path="/change-pin" heading={<div><h2 className="text-lg font-bold">Change PIN</h2>
          <p className="mt-1 text-sm text-slate-700">Confirm your current credential and choose a new one.</p></div>} onSuccess={()=>setChanged(true)}><PinFields current/></SecurityForm>
      </div>}
    </>}
  </SecurityPage>;
}

export function VendorForgotPin() {
  const [notice,setNotice]=useState('');
  return <SecurityPage title="Forgot your supplier PIN?" description="Request a reset link using your verified supplier email. If you cannot access that address, contact NexTrade Operations.">
    {notice?<p role="status" className={panel}>{notice}</p>:
      <SecurityForm label="Request reset link" path="/recovery" onSuccess={data=>setNotice(data.message??'Check your email for instructions.')}>
        <label className="block text-sm font-medium">Registered supplier email
          <input type="email" name="email" maxLength={254} autoComplete="email" className={input} required/>
        </label>
      </SecurityForm>}
  </SecurityPage>;
}

export function VendorResetPin({verifyEmail=false}:{verifyEmail?:boolean}) {
  const [state,setState]=useState<'checking'|'ready'|'done'|'invalid'>(incoming?verifyEmail?'ready':'checking':'invalid');
  const [error,setError]=useState('');
  useEffect(()=>{
    if (!incoming||verifyEmail) return;
    let active=true;
    call('/recovery/check',{token:incoming}).then(()=>{if(active)setState('ready');}).catch(failure=>{
      if(active){setError(failure.message);setState('invalid');}
    });
    return ()=>{active=false;};
  },[verifyEmail]);
  return <SecurityPage title={verifyEmail?'Verify supplier recovery email':'Reset supplier PIN'} account={verifyEmail}>
    {state==='checking'&&<p role="status">Checking the link…</p>}
    {state==='invalid'&&<section className={panel}><p role="alert">{error||'This link is unavailable.'}</p>
      <a className={actionClass} href={verifyEmail?'/vendor/account':'/vendor/forgot-pin'}>Request a new link</a>
    </section>}
    {state==='ready'&&<SecurityForm path={verifyEmail?'/verify-email':'/recovery/reset'} token={incoming}
      label={verifyEmail?'Confirm this email':'Reset PIN'} onSuccess={()=>setState('done')}>
      {verifyEmail?<p>Confirm that this registered email may be used for recovery. Keep your supplier session signed in.</p>:<PinFields/>}
    </SecurityForm>}
    {state==='done'&&(verifyEmail?<section className={panel}><p role="status">Your recovery email is verified.</p>
      <a className={actionClass} href="/vendor/account">Return to account security</a></section>:
      <SignedOut text="Your PIN was reset and previous sessions were signed out."/>)}
  </SecurityPage>;
}
