import React,{useEffect,useState} from 'react';
import {BidExample} from './BidExample';
import {Contact} from './Contact';
import {pages} from './site';

function Brand(){
  return <a className="nt-brand" aria-label="NexTrade Auctions home" href="/">
    <svg width="40" height="40" aria-hidden="true" viewBox="0 0 40 40">
      <rect width="40" height="40" rx="10" fill="#204ed6"/>
      <path d="M10 30V10L30 30V10" fill="none" stroke="white" strokeWidth="4.5" strokeLinejoin="round"/>
      <path d="M21 10H30V19" stroke="#71efcf" fill="none" strokeWidth="4.5"/>
    </svg>
    <span>NexTrade <small>Auctions</small></span>
  </a>;
}

const links=[['/','Home'],['/services','Services'],['/how-it-works','How it works'],['/about','About'],['/contact','Contact']];
function Header({path}:{path:string}){
  const [open,setOpen]=useState(false);
  return <header className="nt-header" onKeyDown={e=>{
    if(open&&e.key==='Escape'){setOpen(false);document.getElementById('nt-menu')?.focus();}
  }}>
    <div className="nt-wrap nt-between">
      <Brand/>
      <button type="button" className="nt-menu" id="nt-menu" aria-expanded={open} aria-controls="nt-nav" onClick={()=>setOpen(!open)}>{open?'Close ×':'Menu ☰'}</button>
      <nav aria-label="Main" id="nt-nav" className={open?'nt-open':''} onClick={()=>setOpen(false)}>
        {links.map(([url,label])=><a key={url} aria-current={path===url?'page':undefined} href={url}>{label}</a>)}
        <a href="/sign-in" aria-current={path==='/sign-in'?'page':undefined}>Sign in</a>
        {path!=='/contact'&&<a className="nt-btn" href="/contact">Request a Demo <span aria-hidden="true">→</span></a>}
      </nav>
    </div>
  </header>;
}

function Services({standalone=false}:{standalone?:boolean}){
  const Heading=standalone?'h1':'h2';
  return <section className="nt-wrap nt-section" id="services">
    <p className="nt-caption">Our services</p>
    <Heading>Which way should bids move?</Heading>
    <div className="nt-pair">
      {['Purchase','Sale'].map((name,i)=><a className={'nt-service'+(i?' nt-sale':'')} key={name} href={i?'/sale-auctions':'/purchase-auctions'}>
        <div className="nt-between"><span className="nt-caption">{i?'Forward auction':'Reverse auction'}</span>
          <svg width="72" height="40" aria-hidden="true" viewBox="0 0 72 40"><path d="M4 32L24 14L39 24L66 5M49 5H66V22" transform={i?undefined:'translate(0 40) scale(1 -1)'} stroke="currentColor" fill="none" strokeWidth="3.5"/></svg>
        </div>
        <h3>{name} auctions</h3>
        <p>{i?'See how competing offers from invited buyers can establish the highest bid for a lot.':'Compare supplier quotes on the same specification as bidders compete to offer a lower price.'}</p>
        <strong>Explore {name.toLowerCase()} auctions →</strong>
      </a>)}
    </div>
  </section>;
}

function Home(){
  return <>
    <section className="nt-hero"><div className="nt-wrap nt-grid">
      <div>
        <p className="nt-caption">Business auctions</p>
        <h1>Buy and sell<br/>with <em>competitive bidding.</em></h1>
        <p className="nt-lede">Invite bidders, compare prices in real time and review the leading offer for every lot before you decide.</p>
        <div className="nt-actions"><a className="nt-btn" href="/contact">Request a Demo <span aria-hidden="true">→</span></a><a href="/how-it-works">How it works</a></div>
      </div>
      <BidExample/>
    </div></section>
    <Services/>
    <section className="nt-wrap nt-overview">
      <div><p className="nt-caption">Company overview</p>
        <h2>Share the process with your team</h2>
        <p>A one-page guide to bid direction, lot preparation and results.</p>
      </div>
      <a className="nt-btn" href="/brochure.pdf" download>Download overview (PDF) ↓</a>
    </section>
    <section className="nt-dark"><div className="nt-wrap nt-section">
      <p className="nt-caption">How it works</p><h2>From invitation to decision</h2>
      <div className="nt-steps">{pages['/how-it-works'].items.map(([title,text],i)=><article key={title}>
        <span>0{i+1}</span><h3>{title}</h3><p>{text}</p>
      </article>)}</div>
      <a className="nt-more" href="/features">See platform features →</a>
    </div></section>
  </>;
}

// null is the static preview. An empty string uses the integrated app's own routes.
function Content({path,search,portal}:{path:string;search:string;portal:string|null}){
  if(path==='/services')return <Services standalone/>;
  if(path==='/sign-in' && portal===null)return <div className="nt-wrap nt-section nt-access">
    <p className="nt-caption">Website preview</p><h1>Sign in</h1>
    <p className="nt-lede">Customer and bidder sign-in is unavailable in this preview. You can explore a sample auction without an account.</p>
    <div className="nt-actions"><a className="nt-btn" href="/bid-example">See sample bids</a><a href="/account-help">Account help</a></div>
  </div>;
  if(path==='/sign-in')return <div className="nt-wrap nt-section nt-access">
    <p className="nt-caption">NexTrade Auctions</p><h1>Sign in</h1>
    <p className="nt-lede">Choose how you’re participating in the auction.</p>
    <div className="nt-pair">
      <a href={portal+'/customer/login'}><strong>Customer sign in ↗</strong><span>Organise a purchase or sale and review results.</span></a>
      <a href={portal+'/vendor/login'}><strong>Bidder sign in ↗</strong><span>Open invitations and submit bids.</span></a>
    </div>
    <a className="nt-more" href="/account-help">Need help signing in?</a>
  </div>;
  if(path==='/account-help')return <div className="nt-wrap nt-section nt-copy">
    <p className="nt-caption">Account access</p><h1>Account help</h1>
    <p className="nt-lede">Use the email address your organisation registered or the one that received the invitation.</p>
    <article><h2>I can’t find my invitation</h2><p>Check spam and your company’s email quarantine. Ask the organiser to confirm the address and resend the invitation if it expired. Open the newest link.</p></article>
    <article><h2>I forgot my bidder PIN</h2><p>Choose Bidder sign in, then Forgot your PIN? Follow the instructions sent to your recovery email. Never share your PIN or reset link.</p></article>
    <article><h2>I can’t access my customer account</h2><p>Complete the email verification and password setup steps in your latest activation message. If you’re still waiting for approval, sign in to check your registration status. For an existing account, contact the person who arranged access for your company.</p></article>
    <div className="nt-actions"><a className="nt-btn" href="/sign-in">Choose sign-in</a><a href="/help">Auction help</a></div>
  </div>;
  const sale=path==='/sale-auctions';
  if(path==='/bid-example')return <div className="nt-wrap nt-section nt-grid">
    <div><p className="nt-caption">Bid illustration</p><h1>Follow a sample auction</h1>
      <p className="nt-lede">Choose Purchase or Sale and advance through three bids on a steel lot. Watch how the leading bidder changes with each offer.</p>
      <p>These are illustrative bids for a steel lot. No bids are submitted.</p>
      <a className="nt-more" href="/contact">Request a Demo →</a>
    </div><BidExample walkthrough initialSale={new URLSearchParams(search).get('type')==='sale'}/>
  </div>;
  if(path==='/contact')return <Contact preview={portal===null}/>;
  const page=pages[path];
  if(!page)return <div className="nt-wrap nt-section"><h1>Page unavailable</h1><a className="nt-more" href="/">Return home →</a></div>;
  return <div className="nt-wrap nt-section nt-copy">
    <p className="nt-caption">NexTrade Auctions</p><h1>{page.title}</h1><p className="nt-lede">{page.intro}</p>
    {path==='/faq'?page.items.map(([title,text])=><details key={title}><summary>{title}</summary><p>{text}</p></details>):
      page.items.map(([title,text],i)=><article key={title}>
        {path==='/how-it-works'&&<span className="nt-caption">Step {i+1}</span>}
        <h2>{title}</h2><p>{text}</p></article>)}
    {path==='/about'&&<a className="nt-more" href="/brochure.pdf" download>Download overview (PDF) ↓</a>}
    <div className="nt-actions"><a className="nt-btn" href="/contact">Request a Demo →</a><a href={sale?'/bid-example?type=sale':'/bid-example'}>See sample bids</a></div>
  </div>;
}

function Footer(){
  return <footer>
    <div className="nt-wrap nt-foot">
      <Brand/>
      <nav aria-label="Footer">
        <a href="/about">About</a><a href="/features">Features</a><a href="/industries">Example lots</a>
        <a href="/faq">FAQ</a><a href="/contact">Contact</a>
        <a href="/help">Help</a><a href="/privacy">Privacy</a><a href="/terms">Terms of use</a>
      </nav>
    </div>
  </footer>;
}

export function LandingPage({pathname=location.pathname,search=location.search,portal=''}:{pathname?:string;search?:string;portal?:string|null}={}){
  const route=pathname.replace(/\/+$/,'')||'/';
  const path=route==='/demo'?'/contact':route;
  useEffect(()=>{
    const title=pages[path]?.title||({'/services':'Auction services','/account-help':'Account help','/sign-in':'Sign in','/bid-example':'Sample bids','/contact':'Contact','/':'Business auctions for buyers and sellers'} as Record<string,string>)[path];
    if(!portal)document.title=(title||'Page unavailable')+' | NexTrade Auctions';
    const legacy=new Map([['#services','/services'],['#example','/bid-example'],['#portals','/sign-in']]);
    const target=legacy.get(location.hash);
    if(target)location.replace(target);
    else if(location.hash==='#main'){
      history.replaceState(null,'',location.pathname+location.search);
      document.getElementById('main')?.focus();
    }
  },[path]);
  return <div className="nt-site">
    <button className="nt-skip" type="button" onClick={()=>document.getElementById('main')?.focus()}>Skip to content</button>
    <Header path={path}/><main id="main" tabIndex={-1}>{path==='/'?<Home/>:<Content path={path} search={search} portal={portal}/>}</main><Footer/>
  </div>;
}
