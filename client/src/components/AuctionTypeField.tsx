import React, {useEffect, useState} from 'react';
import type {AuctionType} from '../types/procurement';

export function AuctionTypeField({value,onChange,locked=false}: {
  value:AuctionType; onChange:(type:AuctionType)=>void; locked?:boolean;
}) {
  const [allowSale,setAllowSale] = useState(false);
  useEffect(() => {
    if (locked) return;
    const controller = new AbortController();
    fetch('/api/auction-types',{signal:controller.signal})
      .then(r => r.ok ? r.json() : null).then(data => setAllowSale(data?.sale === true))
      .catch(() => {});
    return () => controller.abort();
  },[locked]);
  return <label className="block text-xs font-bold text-slate-700">
    Auction type
    <select className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50"
      value={value} disabled={locked || !allowSale}
      onChange={e=>onChange(e.target.value as AuctionType)}>
      <option value="reverse">Purchase · Lowest offer leads</option>
      {(allowSale || value==='forward') && <option value="forward">Sale · Highest offer leads</option>}
    </select>
  </label>;
}
