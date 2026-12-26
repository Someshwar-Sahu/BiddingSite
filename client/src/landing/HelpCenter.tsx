import {PortalSession} from '../components/PortalSession';
import {useEffect,useState} from 'react';
import {SearchInput} from '../components/SearchInput';

type Guide={title:string;intro:string;home:string;items:string[][]};
const common=[
  ['Getting started','Which portal should I use and where is my guide?',
    'Buyers use the customer portal to request auctions. Suppliers sign in to Supplier Hub to bid. Operations staff use the Admin desk.',
    'Sign in to the right portal and select Help in its header. Your guide includes these common questions and the steps for your own role.'],
  ['Getting started','Where is my activation email or verification code?',
    'Check the mailbox used for registration, including spam and company quarantine. Check the address with the person who invited you. Use the latest message for this account.',
    'If a link expired, ask the sender for a fresh invitation. For a missing code, use the resend control when available. Never send a code or activation link to support.'],
  ['Getting started','Why am I sent back to sign-in when I open Help?',
    'Each portal guide checks its own session. Sign in to the matching portal in this browser and open Help from its header. A login in another browser or portal cannot unlock this guide.',
    'If you signed out in another tab, sign in again. On a shared computer, close private tabs when finished.'],
  ['Timing & access','When does bidding open and which time zone is used?',
    'The scheduled date and time are shown in Indian Standard Time (IST). Auction starts in counts down to opening. Bidding ends in counts down to the current live deadline.',
    'Check the latest auction screen after a schedule change. If the clock has reached zero but the room has not opened, check your connection and the current status before acting.'],
  ['Timing & access','What if my connection drops or a screen stops updating?',
    'Restore your connection and reopen the same auction from your portal. Check its reference, current status, deadline and latest saved action.',
    'If a bid or form was in progress, check whether it was accepted before submitting again. If you cannot reconnect, tell the organizer the reference, lot and time immediately.'],
  ['Timing & access','Why does my link open an access error?',
    'Confirm the invitation is for your company and the correct auction. Open the newest link in the browser where you signed in. A different account may not have permission.',
    'If the invitation was removed or expired, ask the sender to confirm your access. Do not forward the entire link or use a colleague’s credentials.'],
  ['Troubleshooting','Why is a PDF missing or failing to open?',
    'Check the event status and sign in with the account that participated or owns the record. Return to the original portal and use its download button again.',
    'Check browser downloads and open the saved file in a PDF viewer. If unavailable, give Operations the auction reference, document type and exact error.'],
  ['Troubleshooting','How do I report a problem without exposing private information?',
    'Contact the NexTrade Operations representative or organizer who arranged your access. Give your role, company, auction reference, IST time, action and exact error.',
    'For a screenshot, crop out credentials, verification codes, invitation URLs, personal information and confidential prices. For an active event, report it immediately.']
];
const general:Guide={title:'Help Center',intro:'Find sign-in help or open your portal for a step-by-step guide.',home:'/',items:[]};
const guides:Record<string,Guide>={
  '/privacy':{title:'Privacy information',intro:'How NexTrade Auctions uses information during procurement.',home:'/',items:[
    ['Accounts and access','NexTrade Operations uses company and contact details, account information and supplier verification records to manage access. Session cookies keep you signed in. Sign out on shared devices.'],
    ['Auction records','The platform records tender specifications, invitations, room visits, bids, changes, deadlines and results. Authorized Operations staff and the buying company can review relevant auction information. Suppliers can access their own participation records.'],
    ['Visibility and messages','Authorized buyer observers may see supplier identities and participation during bidding. External observer links provide a limited view. Email providers and the configured hosting or tunnel service may process traffic needed for delivery and access.'],
    ['Private records and backups','The Admin register contains fee assessments, receipts, remarks and corrections. Operational history, reports and backups can retain earlier information. Keep downloaded reports and exports private.'],
    ['Questions or corrections','Contact NexTrade Operations through the representative who arranged your account. Identify your company, the record and the requested change. Do not include passwords, PINs or one-time codes.']
  ]}
};
export function HelpCenter(){
  const path=location.pathname.replace(/\/$/,'');
  const realm=path.split('/')[2];
  if(realm==='admin'||realm==='customer'||realm==='vendor'){
    return <PortalSession realm={realm}><PrivateGuide realm={realm}/></PortalSession>;
  }
  return <GuideView path={path} guide={general}/>;
}

function PrivateGuide({realm}:{realm:string}){
  const [guide,setGuide]=useState<Guide>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/'+realm+'/help',{cache:'no-store',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])})
      .then(async response=>{
        if(!response.ok) throw Error();
        const data:Guide=await response.json();
        if(!controller.signal.aborted)setGuide(data);
      })
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[realm]);
  if(failed)return <p role="alert" className="p-5">Unable to load this guide. <button className="underline" onClick={()=>location.reload()}>Try again</button></p>;
  if(!guide)return <p role="status" className="p-5">Loading guide…</p>;
  return <GuideView path={'/help/'+realm} guide={guide}/>;
}

function GuideView({path,guide}:{path:string;guide:Guide}){
  const [query,setQuery]=useState('');
  const [topic,setTopic]=useState('');
  const [section,setSection]=useState(location.hash);
  useEffect(()=>{
    const update=()=>setSection(location.hash);
    window.addEventListener('hashchange',update);
    return ()=>window.removeEventListener('hashchange',update);
  },[]);
  const privatePage=guide.home!=='/';
  const privacy=path==='/privacy'||section==='#privacy';
  const info=guides['/privacy'];
  const entries=[...guide.items,...common];
  const groups=[...new Set(entries.map(item=>item[0]))];
  const normalize=(s:string)=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim();
  const words=normalize(query).split(' ').filter(Boolean);
  const results=entries.filter(item=>{
    const text=normalize(item.join(' '));
    return words.every(word=>text.includes(word));
  });
  const visible=results.filter(item=>!topic||item[0]===topic);
  const clear=()=>{setQuery('');setTopic('');};
  const tabs='inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ';
  const active='border-blue-700 bg-blue-700 text-white shadow-sm';
  const inactive='border-slate-300 bg-white text-slate-700 hover:border-blue-400 hover:bg-blue-50';
  return <div className="min-h-screen bg-slate-50 text-slate-900">
    <header className="bg-slate-900 text-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <a href="/" className="flex items-center gap-2 rounded-lg focus-visible:outline-blue-300">
          <span className="rounded-lg bg-blue-600 px-2 py-1.5 text-xs font-black tracking-wide">NTA</span>
          <span className="text-sm font-bold">NexTrade Auctions</span>
        </a>
        <a href={guide.home} className="portal-header-link"><span aria-hidden="true" className="mr-2">←</span>{privatePage?'Return to portal':'Home'}</a>
      </div>
    </header>
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:px-6 sm:py-7">
      <nav className="flex flex-wrap gap-2" aria-label="Help topics">
        <a href={privatePage?path+'#questions':'/help'} aria-current={!privacy?'page':undefined} className={tabs+(!privacy?active:inactive)}>Help Center</a>
        <a href={privatePage?path+'#privacy':'/privacy'} aria-current={privacy?'page':undefined} className={tabs+(privacy?active:inactive)}>Privacy</a>
      </nav>
      <div className="rounded-2xl border border-blue-100 bg-blue-50 p-5 sm:p-6">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{privacy?info.title:guide.title}</h1>
        <p className="mt-1 text-sm leading-6 text-slate-600">{privacy?info.intro:guide.intro}</p>
        {!privacy&&<SearchInput className="mt-4" label="Search this guide" placeholder="Search all questions and answers" value={query} onChange={value=>{setTopic('');setQuery(value);}}/>}
      </div>
      {privacy?<div className="divide-y rounded-2xl border border-slate-200 bg-white">
        {info.items.map(([title,body])=><section className="p-5" key={title}><h2 className="mb-2 font-bold">{title}</h2><p className="leading-relaxed text-slate-700">{body}</p></section>)}
      </div>:<>
        {!privatePage&&<div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-4">
          <span className="mr-2 text-sm font-semibold">Sign in for your guide</span>
          {['Customer','Vendor','Admin'].map(role=><a key={role} className={tabs+inactive} href={'/'+role.toLowerCase()+'/login'}>{role} sign in</a>)}
        </div>}
        <div className="grid items-start gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="rounded-xl border border-slate-200 bg-white p-3">
            <label className="flex items-center gap-3 text-sm font-semibold lg:hidden">Topic
              <select className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 p-2" value={topic} onChange={e=>setTopic(e.target.value)}>
                {['',...groups].map(group=><option key={group} value={group}>{group||'All topics'}</option>)}
              </select>
            </label>
            <div className="hidden space-y-1 lg:block">
              <h2 className="px-3 py-2 text-xs font-bold uppercase tracking-wider text-slate-500">Browse topics</h2>
              {['',...groups].map(group=><button key={group} type="button" aria-pressed={topic===group} onClick={()=>setTopic(group)}
                className={'flex w-full items-center justify-between gap-1 rounded-lg px-3 py-2.5 text-left text-sm font-semibold '+(topic===group?'bg-blue-100 text-blue-900':'text-slate-700 hover:bg-slate-100')}>
                {group||'All topics'}<span className="text-xs tabular-nums">{group?results.filter(item=>item[0]===group).length:results.length}</span>
              </button>)}
            </div>
          </aside>
          <div className="min-w-0 space-y-5">
            <div className="flex items-center justify-between gap-2 text-sm text-slate-600">
              <p role="status">{visible.length} {visible.length===1?'question':'questions'}{query.trim()?' found':''}</p>
              {(topic||query)&&<button type="button" onClick={clear} className={tabs+inactive}>Clear filters</button>}
            </div>
            {!visible.length&&<p className="rounded-xl border bg-white p-5">No matching questions. Clear filters or try a shorter phrase.</p>}
            {groups.map(group=>{
              const rows=visible.filter(item=>item[0]===group);
              return rows.length?<section key={group} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <h2 className="border-b bg-slate-100 px-4 py-3 text-sm font-bold text-slate-700">{group}</h2>
                <div className="divide-y divide-slate-200">
                  {rows.map(([,question,...steps])=><details key={question} className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-sm font-semibold leading-6 hover:bg-blue-50 focus-visible:outline-blue-600 focus-visible:outline-offset-[-3px] group-open:text-blue-800 [&::-webkit-details-marker]:hidden">
                      {question}<span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-lg text-blue-700 group-open:rotate-45">+</span>
                    </summary>
                    <ol className="list-decimal space-y-2 pb-5 pl-10 pr-5 text-sm leading-6 text-slate-700 marker:font-semibold marker:text-blue-700">
                      {steps.map(step=><li className="pl-1" key={step}>{step}</li>)}
                    </ol>
                  </details>)}
                </div>
              </section>:null;
            })}
          </div>
        </div>
      </>}
    </main>
  </div>;
}
