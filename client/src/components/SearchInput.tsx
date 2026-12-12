import { useEffect, useId, useRef } from 'react';

export const searchField = 'h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 text-sm text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60';
export const searchLabel = 'mb-1 block text-sm font-semibold text-slate-800';

export function SearchIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
    <circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>
  </svg>;
}

export function SearchInput({ value, onChange, label = 'Search', placeholder = 'Search…', className = '', loading = false,
  onSearch, debounceMs = 250, showLabel = false }: {
  value: string; onChange: (value: string) => void; label?: string; placeholder?: string; className?: string; loading?: boolean;
  onSearch?: (value: string) => void; debounceMs?: number; showLabel?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!onSearch) return;
    const timer = window.setTimeout(() => onSearch(value), debounceMs);
    return () => window.clearTimeout(timer);
  }, [value, onSearch, debounceMs]);
  return <div className={`min-w-0 ${className}`}>
    {showLabel&&<label htmlFor={id} className={searchLabel}>{label}</label>}
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-4 text-slate-500"><SearchIcon/></span>
      <input ref={input} id={id} type="search" aria-label={showLabel?undefined:label} value={value} placeholder={placeholder} aria-busy={loading}
        className={`${searchField} pl-9 ${loading ? 'pr-28' : 'pr-10'} [&::-webkit-search-cancel-button]:hidden`}
        onChange={event => onChange(event.target.value)} onKeyDown={event => {
          if (event.key === 'Escape' && value) { event.preventDefault(); event.stopPropagation(); onChange(''); }
        }}/>
      {loading && <span role="status" className="absolute right-9 top-4 text-xs text-slate-600">Loading…</span>}
      {value && <button type="button" aria-label="Clear search" className="absolute right-1 top-1 h-10 w-8 rounded-lg text-slate-600 hover:bg-slate-200"
        onClick={() => { onChange(''); input.current?.focus(); }}>×</button>}
    </div>
  </div>;
}
