import {useId,type ReactNode} from 'react';
import {Link} from 'react-router-dom';

export const billingPanel='min-w-0 rounded-lg border border-slate-200 bg-white';
export const billingFocus='focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700';
export const billingButton='inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-blue-400 hover:bg-blue-50 '+billingFocus;
export const billingPrimary='inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 '+billingFocus;

export function BillingTable({label,columns,children}:{label:string;columns:(string|{label:string;numeric?:boolean})[];children:ReactNode}) {
  return <div role="region" aria-label={label} tabIndex={0} className={'min-w-0 max-w-full overflow-x-auto rounded-lg border border-slate-200 '+billingFocus}>
    <table className="w-full text-left text-sm">
      <thead><tr>{columns.map(column=>{
        const text=typeof column==='string'?column:column.label;
        return <th key={text} scope="col" className={'px-3 py-2.5 '+(typeof column!=='string'&&column.numeric?'text-right':'')}>{text}</th>;
      })}</tr></thead>
      <tbody className="divide-y divide-slate-200 [&_td]:align-top [&_td]:px-3 [&_td]:py-3">{children}</tbody>
    </table>
  </div>;
}

export function BillingHeading({title,description,actions}:{title:string;description:string;actions?:ReactNode}) {
  return <header className="flex flex-wrap items-end justify-between gap-3 pb-1">
    <div className="min-w-0"><h1 className="break-words text-2xl font-bold tracking-tight text-slate-950">{title}</h1>
      <p className="mt-1 break-words text-sm text-slate-600">{description}</p></div>
    {actions&&<div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </header>;
}

export function BillingSection({title,action,children}:{title:string;action?:ReactNode;children:ReactNode}) {
  const id=useId();
  return <section aria-labelledby={id} className={billingPanel+' p-4'}>
    <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id={id} className="font-bold text-slate-950">{title}</h2>{action}
    </header>
    {children}
  </section>;
}

export function PrimaryMetrics({items}:{items:{label:string;value:string;highlight?:boolean;attention?:boolean}[]}) {
  return <dl aria-label="Financial summary" className={billingPanel+' grid grid-cols-2 overflow-hidden lg:grid-cols-4'}>
    {items.map(item=><div key={item.label} className={'min-w-0 border border-slate-100 px-3 py-4 sm:px-4 '+(item.highlight?'bg-navy text-white':'text-slate-950')}>
      <dt className={'min-h-8 text-xs font-medium leading-tight '+(item.highlight?'text-blue-100':'text-slate-600')}>{item.label}</dt>
      <dd className={'break-words font-bold tracking-tight tabular-nums '+(item.highlight?'text-xl xl:text-2xl':item.attention?'text-lg text-amber-800':'text-lg')}>{item.value}</dd>
    </div>)}
  </dl>;
}

export function BillingFacts({items,compact=false}:{items:{label:string;value:ReactNode}[];compact?:boolean}) {
  return <dl className={compact?'grid gap-x-5 xl:grid-cols-2':'divide-y divide-slate-100'}>
    {items.map(item=><div className={'flex min-w-0 items-baseline justify-between gap-3 py-2 text-sm '+
      (compact?'border-b border-slate-100':'first:pt-0 last:pb-0')} key={item.label}>
      <dt className="text-slate-600">{item.label}</dt><dd className="min-w-0 break-words text-right font-semibold tabular-nums text-slate-950">{item.value}</dd>
    </div>)}
  </dl>;
}

export function BillingQueue({items,empty}:{items:{label:string;count:number;to:string}[];empty:string}) {
  const id=useId();
  if (!items.length) return <p className="text-sm text-slate-600">{empty}</p>;
  return <ul className="divide-y divide-slate-100">{items.map((item,index)=><li key={item.label}>
    <Link to={item.to} aria-labelledby={`${id}-label-${index}`} aria-describedby={`${id}-count-${index}`}
      className={'flex min-w-0 items-center justify-between gap-3 rounded-sm px-1 py-2.5 text-sm font-medium text-slate-800 hover:bg-blue-50 hover:text-blue-900 '+billingFocus}>
      <span id={`${id}-label-${index}`}>{item.label}</span><span className="flex shrink-0 items-center gap-2"><strong id={`${id}-count-${index}`} className="rounded-md bg-slate-100 px-2 py-0.5 tabular-nums text-slate-800">{item.count.toLocaleString('en-IN')}</strong><span aria-hidden="true">›</span></span>
    </Link>
  </li>)}</ul>;
}

export function BillingStatus({children,tone='neutral'}:{children:ReactNode;tone?:'neutral'|'attention'|'success'|'restricted'}) {
  const style={neutral:'bg-slate-100 text-slate-700',attention:'bg-amber-50 text-amber-900',success:'bg-emerald-50 text-emerald-800',restricted:'bg-rose-50 text-rose-800'};
  return <span className={'inline-block rounded px-2 py-1 text-xs font-semibold leading-tight '+style[tone]}>{children}</span>;
}
