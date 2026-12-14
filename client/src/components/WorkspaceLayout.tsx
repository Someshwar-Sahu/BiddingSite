import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Link,useLocation} from 'react-router-dom';

export type WorkspaceLink={label:string;to:string;active:boolean};

export function useWorkspaceHeader() {
  const shell=useRef<HTMLDivElement>(null);
  const header=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const container=shell.current,bar=header.current;
    if (!container||!bar) return;
    const measure=()=>container.style.setProperty('--workspace-header',`${bar.getBoundingClientRect().height}px`);
    const observer=new ResizeObserver(measure);
    measure();
    observer.observe(bar);
    return ()=>observer.disconnect();
  },[]);
  return {shell,header};
}

export function WorkspaceLayout({label,links,children}:{label:string;links:WorkspaceLink[];children:ReactNode}) {
  const location=useLocation();
  const [opened,setOpened]=useState<string|null>(null);
  const open=opened===location.key;
  return <div className="grid min-w-0 gap-5 md:grid-cols-[12rem_minmax(0,1fr)]">
    <aside aria-label={label+' sidebar'} className="workspace-sidebar min-w-0 rounded-lg border border-slate-200 bg-white p-2 md:self-start">
      <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-semibold md:hidden"
        aria-expanded={open} aria-controls="workspace-navigation" onClick={()=>setOpened(open?null:location.key)}>
        <span>{label}</span><span aria-hidden="true">{open?'−':'+'}</span>
      </button>
      <nav id="workspace-navigation" aria-label={label} className={open?'grid gap-1':'hidden gap-1 md:grid'}>
        {links.map(item=><Link key={item.to} to={item.to} aria-current={item.active?'page':undefined} onClick={()=>setOpened(null)}
          className={'rounded-md border-l-2 px-3 py-2.5 text-sm font-medium leading-snug focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700 '+
            (item.active?'border-blue-600 bg-blue-50 font-semibold text-blue-950':'border-transparent text-slate-700 hover:bg-slate-100')}>{item.label}</Link>)}
      </nav>
    </aside>
    <div className="min-w-0">{children}</div>
  </div>;
}

export function BillingLayout({admin=false,agreed=true,children}:{admin?:boolean;agreed?:boolean;children:ReactNode}) {
  const {pathname,search}=useLocation();
  const root=admin?'/admin/billing':'/customer/billing';
  const params=new URLSearchParams(search);
  const token=params.get('kind')==='token';
  const active=(segment:string)=>pathname===root+segment||pathname.startsWith(root+segment+'/');
  const company=admin?(pathname.match(/^\/admin\/billing\/(?:companies|(?:payments|pay-later|tokens|refunds)\/company)\/([^/]+)/)?.[1]??
    (params.get('company')?encodeURIComponent(params.get('company')!):'')):'';
  const scope=company?'company='+company:'';
  const links:WorkspaceLink[]=[
    {label:'Overview',to:root+(admin?(company?'/companies/'+company:''):'/overview'),
      active:admin?pathname===root||active('/companies'):active('/overview')},
    {label:admin?'Fee agreements':'Fee agreement',to:root+(admin?'/fees'+(scope?'?'+scope:''):''),active:admin?active('/fees'):pathname===root},
    {label:'Service quotations',to:root+'/quotations'+(scope?'?'+scope:''),active:active('/quotations')&&!token},
    {label:'Token purchase quotations',to:root+'/quotations?kind=token'+(scope?'&'+scope:''),active:active('/quotations')&&token},
    ...[['Payments','payments'],['Pay-later','pay-later'],['Tokens','tokens'],['Refunds','refunds']]
      .map(([label,segment])=>({label,to:root+'/'+segment+(company?'/company/'+company:''),active:active('/'+segment)})),
  ];
  return <WorkspaceLayout label="Billing sections" links={agreed?links:links.slice(1,2)}>{children}</WorkspaceLayout>;
}
