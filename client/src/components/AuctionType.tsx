import React from 'react';
import type {AuctionType} from '../types/procurement';

export type TypeFilter = '' | AuctionType;

export function AuctionTypeSelect({value,onChange}:{value:TypeFilter;onChange:(type:TypeFilter)=>void}) {
  return <select aria-label="Filter by auction type" value={value} onChange={e=>onChange(e.target.value as TypeFilter)}
    className="min-h-10 max-w-full shrink-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600">
    <option value="">All Types</option>
    <option value="reverse">Purchase</option>
    <option value="forward">Sale</option>
  </select>;
}

export function AuctionBadge({type}:{type?:AuctionType|null}) {
  if (type!=='forward' && type!=='reverse') return null;
  const sale=type==='forward';
  return <span className={'mr-1.5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1 align-middle text-xs font-semibold ring-1 ring-inset '+
    (sale?'bg-emerald-50 text-emerald-900 ring-emerald-200':'bg-blue-50 text-blue-900 ring-blue-200')}>
    <span aria-hidden="true" className={'h-1.5 w-1.5 rounded-full '+(sale?'bg-emerald-600':'bg-blue-600')}/>
    {sale?'Sale':'Purchase'}
  </span>;
}
