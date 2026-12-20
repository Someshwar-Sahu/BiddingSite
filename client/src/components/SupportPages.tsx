import {useEffect,useRef,useState} from 'react';
import {BrandMark} from './BrandMark';
import {SearchInput} from './SearchInput';

type Realm='admin'|'customer'|'vendor';
type Article={id:string;title:string;category:string;description?:string;keywords?:readonly string[];steps:readonly string[];destination:readonly [string,string]};
type Section={title:string;paragraphs:readonly string[];subsections?:readonly Section[];links?:readonly {label:string;href:string}[]};
type Legal={title:string;version:string;audience?:string;effectiveDate?:string|null;sections:readonly (Section|readonly [string,string])[]};
type LegalKind='customer-terms'|'vendor-terms'|'privacy'|'terms'|'privacy-archive';
const link='font-semibold text-blue-800 underline underline-offset-2 focus-visible:outline focus-visible:outline-blue-700';
const panel='min-w-0 rounded-xl border border-slate-300 bg-surface p-4 sm:p-6';
const homes={admin:'/admin/auctions',customer:'/customer/dashboard',vendor:'/vendor/dashboard'};

function useSupport<T>(url:string) {
  const [data,setData]=useState<T>();
  const [error,setError]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setData(undefined);
    setError(false);
    fetch(url,{signal:controller.signal}).then(response=>{
      if (!response.ok) throw new Error('Support request failed.');
      return response.json() as Promise<T>;
    }).then(value=>{if (!controller.signal.aborted) setData(value);}).catch(()=>{
      if (!controller.signal.aborted) setError(true);
    });
    return ()=>controller.abort();
  },[url,attempt]);
  return {data,error,retry:()=>retry(value=>value+1)};
}

export function LegalLinks({realm,newTab=false}:{realm:'customer'|'vendor';newTab?:boolean}) {
  const suffix=newTab?'':'?from='+realm+'-help';
  return <nav aria-label="Platform policies" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
    <a className={link} href={'/terms/'+realm+suffix} target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>{realm==='customer'?'Customer':'Vendor'} Terms and Conditions</a>
    <a className={link} href={'/privacy'+suffix} target={newTab?'_blank':undefined} rel={newTab?'noopener noreferrer':undefined}>Privacy Policy</a>
  </nav>;
}

export function HelpCenter({realm}:{realm:Realm}) {
  const {data,error,retry}=useSupport<Article[]>('/api/'+realm+'/help');
  const [query,setQuery]=useState('');
  const [category,setCategory]=useState('All articles');
  const [selected,setSelected]=useState(()=>new URLSearchParams(window.location.search).get('topic')??'');
  const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const categories=['All articles',...new Set(data?.map(article=>article.category))];
  const articles=data?.filter(article=>(category==='All articles'||article.category===category)&&words.every(word=>
    [article.title,article.category,article.description,...(article.keywords??[]),...article.steps].join(' ').toLowerCase().includes(word)));
  const opened=articles?.find(article=>article.id===selected);
  function chooseCategory(value:string) {setCategory(value);setSelected('');}
  return <section className="support-workspace mx-auto w-full max-w-7xl space-y-5 px-4 py-6" aria-labelledby="help-heading">
    <header className="space-y-3">
      <a className={link+' text-sm'} href={homes[realm]}>← Back to {realm==='admin'?'Operations Desk':realm==='customer'?'Buyer portal':'Supplier Hub'}</a>
      <h1 id="help-heading" className="text-3xl font-bold text-ink">Help Center</h1>
      <SearchInput label="Search help articles" placeholder="Search by task or term" value={query} onChange={value=>{setQuery(value);setCategory('All articles');setSelected('');}} className="max-w-xl"/>
    </header>
    {error?<p role="alert" className={panel}>Help could not be loaded. <button className={link} onClick={retry}>Retry</button></p>:
      !articles?<p role="status" className={panel}>Loading help articles…</p>:
      <div className="grid min-w-0 gap-5 md:grid-cols-[13rem_minmax(0,1fr)]">
        <aside className={panel+' workspace-sidebar self-start'}>
          <h2 className="mb-3 text-sm font-bold text-slate-700">Categories</h2>
          <nav aria-label="Help categories" className="flex flex-wrap gap-1 md:flex-col">{categories.map(item=><button type="button" key={item} aria-pressed={category===item} onClick={()=>chooseCategory(item)} className={'rounded-lg px-3 py-2 text-left text-sm font-semibold focus-visible:outline focus-visible:outline-blue-700 '+(category===item?'bg-blue-100 text-blue-900':'hover:bg-slate-200')}>{item}</button>)}</nav>
          {realm!=='admin'&&<div className="mt-5 border-t border-slate-300 pt-4"><LegalLinks realm={realm}/></div>}
        </aside>
        <div className="min-w-0 space-y-3">
          <div className={panel+' space-y-3'}>
            <h2 className="text-lg font-bold">{category}</h2>
            <p role="status" className="text-sm text-slate-700">{articles.length===0?'No matching articles.':articles.length+' matching '+(articles.length===1?'article':'articles')}</p>
            {articles.length===0&&<p className="text-sm text-slate-700">Try a different term or clear the search to browse the available topics.</p>}
            {articles.map(article=><div key={article.id} className="overflow-hidden rounded-lg border border-slate-300">
              <button type="button" aria-expanded={opened?.id===article.id} aria-controls={'help-'+article.id} onClick={()=>setSelected(opened?.id===article.id?'':article.id)} className={'flex w-full items-start justify-between gap-3 p-4 text-left focus-visible:outline focus-visible:outline-blue-700 '+(opened?.id===article.id?'bg-blue-100':'hover:bg-slate-200')}>
                <span className="min-w-0"><span className="block font-semibold text-ink">{article.title}</span><span className="mt-1 block text-sm text-slate-700">{article.description??article.steps[0]}</span></span><span aria-hidden="true">{opened?.id===article.id?'−':'+'}</span>
              </button>
              <div id={'help-'+article.id} hidden={opened?.id!==article.id}>
                {opened?.id===article.id&&<article className="space-y-4 border-t border-slate-300 p-4 sm:p-6">
                  <h3 className="text-lg font-bold">{article.title}</h3>
                  <ol className="list-decimal space-y-3 pl-5 leading-relaxed">{article.steps.map(step=><li key={step}>{step}</li>)}</ol>
                  <a className={link} href={article.destination[1]}>{article.destination[0]}</a>
                </article>}
              </div>
            </div>)}
          </div>
        </div>
      </div>}
  </section>;
}

function LegalHeader() {return <header className="legal-brand flex flex-wrap items-center gap-3 border-b border-slate-300 bg-surface px-5 py-4"><BrandMark/><span className="text-lg font-bold">NexTrade Auctions</span><a href="/" className={link+' ml-auto text-sm'}>Home</a></header>;}

export function TermsDirectory() {
  return <div className="min-h-screen bg-app"><LegalHeader/><main className="mx-auto max-w-4xl space-y-5 px-4 py-8"><h1 className="text-3xl font-bold">Terms and Conditions</h1><p>Choose the document for your role.</p>
    <div className="grid gap-4 sm:grid-cols-2">{(['customer','vendor'] as const).map(realm=><a key={realm} href={'/terms/'+realm} className={panel+' block hover:border-blue-600 focus-visible:outline focus-visible:outline-blue-700'}><h2 className="text-xl font-bold">{realm==='customer'?'Customer':'Vendor'} Terms and Conditions</h2><p className="mt-2 text-slate-700">{realm==='customer'?'Corporate buying and commercial services':'Supplier participation and bidding'}</p><span className="mt-3 block text-blue-800">Read document →</span></a>)}</div>
    <nav className="flex flex-wrap gap-4 text-sm" aria-label="Related documents"><a className={link} href="/privacy">Privacy Policy</a><a className={link} href="/terms/archive">Previous platform terms draft</a><a className={link} href="/legal/archive/customer-terms-draft-2026-12-19">Previous customer terms draft</a><a className={link} href="/legal/archive/vendor-terms-draft-2026-12-19">Previous vendor terms draft</a><a className={link} href="/legal/archive/privacy-draft-2026-12-19">Previous privacy draft</a><a className={link} href="/privacy/archive">Original privacy draft</a></nav>
  </main></div>;
}

export function LegalPage({kind,archiveVersion}:{kind:LegalKind;archiveVersion?:string}) {
  const endpoint=archiveVersion?'/api/legal/archive/'+encodeURIComponent(archiveVersion):kind==='privacy-archive'?'/api/legal/archive/privacy-draft-2026-12-15':'/api/legal/'+kind;
  const {data,error,retry}=useSupport<Legal>(endpoint);
  const [active,setActive]=useState('section-1');
  const [contentsOpen,setContentsOpen]=useState(false);
  const contents=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!data)return;
    let frame=0;
    const headings=Array.from(document.querySelectorAll<HTMLElement>('.legal-body section[id]'));
    const update=()=>{
      frame=0;
      let current=headings[0];
      for(const heading of headings) {if(heading.getBoundingClientRect().top<=105)current=heading;else break;}
      if(document.documentElement.scrollHeight>innerHeight&&window.scrollY+innerHeight>=document.documentElement.scrollHeight-2) current=headings[headings.length-1];
      if(current)setActive(current.id);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
    schedule();
    window.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('resize',schedule);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);};
  },[data]);
  useEffect(()=>{
    const nav=contents.current;
    const selected=nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if(!nav||!selected||window.innerWidth<1024)return;
    const bounds=nav.getBoundingClientRect(),item=selected.getBoundingClientRect();
    if(item.bottom>bounds.bottom)nav.scrollTop+=item.bottom-bounds.bottom+12;
    else if(item.top<bounds.top)nav.scrollTop-=bounds.top-item.top+12;
  },[active]);
  const from=new URLSearchParams(window.location.search).get('from');
  const back=from==='customer-help'?'/customer/help':from==='vendor-help'?'/vendor/help':kind==='customer-terms'?'/customer/login':kind==='vendor-terms'?'/vendor/login':'/terms';
  const sections=data?.sections.map(item=>'title' in item?item:{title:item[0],paragraphs:[item[1]]} as Section)??[];
  const jump=(id:string)=>{setActive(id);setContentsOpen(false);if(window.innerWidth<1024)requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView());};
  const tocLink=(id:string,label:string)=><a href={'#'+id} aria-current={active===id?'location':undefined} onClick={()=>jump(id)} className={'block rounded-md px-2 py-1.5 text-sm focus-visible:outline focus-visible:outline-blue-700 '+(active===id?'bg-blue-100 font-bold text-blue-900':'text-slate-700 hover:bg-slate-200')}>{label}</a>;
  const controls='inline-flex items-center justify-center rounded-lg border border-slate-300 bg-surface px-4 py-2 font-semibold text-blue-900 hover:border-blue-600 focus-visible:outline focus-visible:outline-blue-700 disabled:opacity-50';
  const renderText=(section:Section)=><>{section.paragraphs.map(p=><p key={p} className="leading-relaxed">{p}</p>)}{section.links?.map(item=><p key={item.href}><a href={item.href} target="_blank" rel="noopener noreferrer" className={link}>{item.label}</a></p>)}</>;
  return <div className="legal-document min-h-screen bg-app"><LegalHeader/><main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:py-9">
    <nav className="legal-navigation flex flex-wrap items-center gap-3 text-sm" aria-label="Document navigation"><a className={link+' mr-auto'} href={back}>← Back to {back.includes('help')?'Help Center':back==='/terms'?'document directory':'sign-in'}</a><button type="button" disabled={!data} className={controls} onClick={()=>window.print()}>Print document</button>{data&&<a className={controls} href={'/api/legal/document/'+encodeURIComponent(data.version)+'/pdf'} download>Download PDF</a>}</nav>
    <header className={panel+' legal-heading space-y-2'}>
      <h1 className="text-2xl font-bold sm:text-3xl">{data?.title??'Legal document'}</h1>
      {data?.audience&&<p className="text-slate-700">{data.audience}</p>}
      {data&&<p className="text-sm text-slate-700 break-words">Version {data.version} · Effective date {data.effectiveDate??'Pending approval'}</p>}
      <p className="text-sm font-semibold text-amber-900">{archiveVersion||kind==='terms'||kind==='privacy-archive'?'Historical draft':'Draft — pending publication'}</p>
    </header>
    {error?<p role="alert" className={panel}>This document could not be loaded. <button className={link} onClick={retry}>Retry</button></p>:!data?<p role="status" className={panel}>Loading document…</p>:
      <div className="legal-layout grid min-w-0 gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <aside className="legal-contents min-w-0 self-start lg:sticky lg:top-4">
          <button type="button" className={controls+' w-full justify-between lg:hidden'} aria-expanded={contentsOpen} aria-controls="legal-contents-list" onClick={()=>setContentsOpen(!contentsOpen)}>Contents <span aria-hidden="true">{contentsOpen?'−':'+'}</span></button>
          <nav id="legal-contents-list" ref={contents} aria-label="Contents" className={'mt-2 rounded-xl bg-surface p-3 lg:mt-0 lg:block lg:max-h-[calc(100dvh-2rem)] lg:overflow-auto '+(contentsOpen?'block':'hidden')}><h2 className="mb-2 hidden px-2 font-bold lg:block">Contents</h2><ol className="space-y-1">{sections.map((section,i)=><li key={section.title}>{tocLink('section-'+(i+1),(i+1)+'. '+section.title)}{section.subsections&&<ol className="pl-3">{section.subsections.map((sub,j)=><li key={sub.title}>{tocLink('section-'+(i+1)+'-'+(j+1),(i+1)+'.'+(j+1)+' '+sub.title)}</li>)}</ol>}</li>)}</ol></nav>
        </aside>
        <article className="legal-body min-w-0 space-y-9 rounded-xl bg-surface px-5 py-7 sm:px-9 sm:py-10 lg:px-12">{sections.map((section,i)=><section id={'section-'+(i+1)} key={section.title} tabIndex={-1} className="scroll-mt-6 space-y-4 focus-visible:outline focus-visible:outline-blue-700">
          <h2 className="text-xl font-bold tracking-tight">{i+1}. {section.title}</h2>{renderText(section)}
          {section.subsections?.map((sub,j)=><section key={sub.title} id={'section-'+(i+1)+'-'+(j+1)} tabIndex={-1} className="scroll-mt-6 space-y-3 focus-visible:outline focus-visible:outline-blue-700"><h3 className="font-bold">{i+1}.{j+1} {sub.title}</h3>{renderText(sub)}</section>)}
        </section>)}</article>
      </div>}
  </main></div>;
}
