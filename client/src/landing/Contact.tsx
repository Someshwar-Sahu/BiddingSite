import React,{useEffect,useRef,useState} from 'react';

type Availability={enabled:boolean;contact:string};
const notices:Record<number,string>={
  400:'Check your name, company, email, message and consent before trying again.',
  409:'This enquiry has already been submitted or is being processed. Please check before sending again.',
  413:'Your enquiry is too long. Shorten the message and try again.',
  429:'Too many attempts. Please wait ten minutes before trying again.',
  503:'Online enquiries are currently closed.'
};

export function Contact({preview=false}:{preview?:boolean}={}){
  const [config,setConfig]=useState<Availability|null>(null);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState('');
  const sending=useRef(false);
  useEffect(()=>{
    if(preview)return;
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),10000);
    let active=true;
    setFailed(false);
    fetch('/api/enquiries',{signal:controller.signal,credentials:'omit',cache:'no-store'})
      .then(async res=>{
        if(!res.ok)throw Error();
        const data=await res.json();
        if(typeof data.enabled!=='boolean'||typeof data.contact!=='string')throw Error();
        if(active)setConfig(data);
      }).catch(()=>{if(active)setFailed(true);}).finally(()=>clearTimeout(timer));
    return ()=>{active=false;clearTimeout(timer);controller.abort();};
  },[attempt,preview]);

  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!config?.enabled||sending.current)return;
    const form=new FormData(event.currentTarget);
    const payload={...Object.fromEntries(form),consent:form.has('consent')};
    sending.current=true;setBusy(true);setError('');
    const controller=new AbortController();
    const timer=window.setTimeout(()=>controller.abort(),20000);
    try{
      const res=await fetch('/api/enquiries',{method:'POST',headers:{'Content-Type':'application/json'},
        credentials:'omit',signal:controller.signal,body:JSON.stringify(payload)});
      if(res.status===202&&(await res.json()).accepted===true)setSent(true);
      else if(notices[res.status])setError(notices[res.status]);
      else throw Error();
    }catch{
      setError('We could not confirm delivery. Your entries are still here. Retry or use the email address shown on this page.');
    }finally{clearTimeout(timer);sending.current=false;setBusy(false);}
  }

  return <section className="nt-wrap nt-section nt-contact">
    <div>
      <p className="nt-caption">Contact</p><h1>Request a Demo</h1>
      <p className="nt-lede">Tell us what you want to buy or sell, the approximate quantity and how many bidders you expect.</p>
      <h2>Service fees</h2>
      <p>We discuss fees privately by phone or email based on your auction requirements.</p>
      {config?.enabled&&<p className="nt-direct">Prefer email? <a href={'mailto:'+config.contact}>{config.contact}</a></p>}
      <div className="nt-actions"><a href="/bid-example">See sample bids →</a><a href="/account-help">Account help</a></div>
    </div>
    <div className="nt-inquiry">
      {preview?<><h2>Website preview</h2><p>Demo requests and online enquiries are unavailable in this preview.</p>
        <a className="nt-more" href="/brochure.pdf" download>Download the overview (PDF) ↓</a></>:
        failed?<><p role="alert">We could not load the enquiry form.</p><button className="nt-more" onClick={()=>setAttempt(a=>a+1)}>Try again</button></>:
        !config?<p role="status">Checking enquiry availability…</p>:
        !config.enabled?<><h2>Online enquiries are currently closed</h2>
          <p>If you have an invitation, contact the organiser who sent it. You can still explore how competitive bidding works.</p>
          <a className="nt-more" href="/brochure.pdf" download>Download the overview (PDF) ↓</a></>:
        sent?<div role="status"><h2>Thank you</h2><p>Your request was accepted for delivery. We’ll use the email address you provided to respond.</p></div>:
        <form onSubmit={submit} aria-label="Demo enquiry" method="post" action="/api/enquiries">
          <h2>Your enquiry</h2>
          <p>All fields are required. Please leave out passwords, private bids and identity documents.</p>
          <label>Your name<input name="name" autoComplete="name" required maxLength={80}/></label>
          <label>Company<input name="company" autoComplete="organization" required maxLength={120}/></label>
          <label>Work email<input type="email" name="email" autoComplete="email" required maxLength={254}/></label>
          <label>Interest<select name="interest" required defaultValue="">
            <option value="" disabled>Choose a topic</option>
            {['Purchase','Sale','Both','General enquiry'].map(value=><option key={value}>{value}</option>)}
          </select></label>
          <label>What would you like to discuss?<textarea name="message" rows={4} maxLength={1000} required/></label>
          <input hidden name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"/>
          <label className="nt-consent"><input type="checkbox" name="consent" required/>
            <span>I agree to NexTrade using these details to respond to my enquiry. <a target="_blank" rel="noopener noreferrer" href="/privacy">Privacy information</a></span>
          </label>
          {error&&<p role="alert">{error}</p>}
          <button className="nt-btn" type="submit" disabled={busy}>{busy?'Sending…':'Send enquiry'}</button>
        </form>}
    </div>
  </section>;
}
