import React from 'react';
import {AuctionTypeSelect,type TypeFilter} from './AuctionType';

interface Props {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
  auctionFilter?: {value:TypeFilter;onChange:(type:TypeFilter)=>void;reset:()=>void};
}

export const SearchBar: React.FC<Props> = ({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
  auctionFilter,
}) => {
  const input = (
    <div className={`relative flex items-center ${auctionFilter?'min-w-0 flex-1':className}`}>
      <span className="absolute left-3 text-slate-400 select-none pointer-events-none text-xs">
        🔍
      </span>
      <input
        type="text"
        aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-8 pr-8 py-2 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 focus:border-blue-500 rounded-xl text-xs text-slate-800 placeholder-slate-400 outline-none transition-all shadow-2xs font-medium focus:ring-2 focus:ring-blue-100"
      />
      {value.trim() && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2.5 text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-full hover:bg-slate-200 cursor-pointer transition-colors"
          title="Clear search"
        >
          ✕
        </button>
      )}
    </div>
  );
  if (!auctionFilter) return input;
  return <div className={'flex min-w-0 flex-wrap items-center gap-2 '+className}>
    <div className="min-w-0 flex-[1_1_12rem]">{input}</div>
    <AuctionTypeSelect value={auctionFilter.value} onChange={auctionFilter.onChange}/>
    <button type="button" onClick={auctionFilter.reset}
      className="min-h-10 rounded-lg px-2 text-xs font-semibold text-blue-800 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-600">
      Reset filters
    </button>
  </div>;
};

