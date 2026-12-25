import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { SearchIcon, searchField } from './SearchInput';

export type SearchOption = { id: string; primary: string; secondary?: string; searchFields?: readonly string[] };

export function SearchableSelect({ options, value, onChange, label, placeholder, emptyMessage = 'No matching options.',
  resultsLabel = label + ' options', disabled = false, required = false, loading = false, allowClear = true, onQueryChange }: {
  options: readonly SearchOption[]; value: string; onChange: (id: string) => void; label: string; placeholder: string;
  emptyMessage?: string; resultsLabel?: string; disabled?: boolean; required?: boolean; loading?: boolean; allowClear?: boolean;
  onQueryChange?: (query: string) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [position, setPosition] = useState<CSSProperties>();
  const expanded = open && !disabled;
  const selected = options.find(option => option.id === value);
  const term = query.trim().toLowerCase();
  const matches = onQueryChange ? options : options.filter(option =>
    (option.searchFields ?? [option.primary, option.secondary ?? '']).some(field => field.toLowerCase().includes(term)));
  const active = loading ? undefined : matches[highlight];
  function updateQuery(next: string) { setQuery(next); setHighlight(-1); onQueryChange?.(next); }
  function close() { setOpen(false); updateQuery(''); }
  function select(option: SearchOption) { onChange(option.id); close(); }

  useLayoutEffect(() => {
    if (!expanded) return;
    const viewport = window.visualViewport;
    function place() {
      const rect = input.current?.getBoundingClientRect();
      if (!rect) return;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const below = bottom - rect.bottom - 8;
      const above = rect.top - top - 8;
      const upwards = below < 224 && above > below;
      const leftEdge = viewport?.offsetLeft ?? 0;
      const widthAvailable = viewport?.width ?? window.innerWidth;
      const width = Math.min(rect.width, widthAvailable);
      setPosition({ left: Math.max(leftEdge, Math.min(rect.left, leftEdge + widthAvailable - width)), width,
        visibility: rect.bottom < top || rect.top > bottom ? 'hidden' : 'visible',
        maxHeight: Math.max(0, Math.min(264, upwards ? above : below)),
        ...(upwards ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) });
    }
    place();
    const observer = new ResizeObserver(place);
    if (input.current) observer.observe(input.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [expanded]);

  useLayoutEffect(() => {
    if (!expanded) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target) && !popup.current?.contains(event.target)) {
        setOpen(false); setQuery(''); setHighlight(-1); onQueryChange?.('');
      }
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [expanded, onQueryChange]);

  useLayoutEffect(() => {
    const results = list.current;
    const option = results?.children[highlight] as HTMLElement | undefined;
    if (!expanded || !results || !option) return;
    if (option.offsetTop < results.scrollTop) results.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > results.scrollTop + results.clientHeight)
      results.scrollTop = option.offsetTop + option.offsetHeight - results.clientHeight;
  }, [expanded, highlight]);

  const secondary = !expanded && selected?.secondary;
  const portalTarget = position && (input.current?.closest('dialog[open]') ?? document.body);
  return <div ref={root} className="min-w-0" onBlur={event => {
    if (event.relatedTarget instanceof Node && (root.current?.contains(event.relatedTarget) || popup.current?.contains(event.relatedTarget))) return;
    if (expanded) close();
  }}>
    <label htmlFor={id} className="mb-1 block text-sm font-semibold text-slate-800">{label}{required && <span aria-hidden="true"> *</span>}</label>
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-4 text-slate-500"><SearchIcon/></span>
      <input ref={input} id={id} role="combobox" type="text" autoComplete="off" disabled={disabled} aria-required={required}
        aria-expanded={expanded} aria-autocomplete="list" aria-busy={loading}
        aria-controls={expanded ? id+'-options' : undefined} aria-activedescendant={expanded && active ? id+'-'+highlight : undefined}
        aria-describedby={secondary ? id+'-identity' : undefined}
        className={`${searchField} pl-9 pr-10 ${secondary ? 'pb-4 font-semibold' : ''}`}
        placeholder={loading ? 'Loading…' : placeholder} value={expanded ? query : selected?.primary ?? ''}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={event => { setOpen(true); updateQuery(event.target.value); }}
        onKeyDown={event => {
          if (event.key === 'Tab' && expanded) close();
          if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); close(); }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault(); setOpen(true);
            if (!loading && matches.length) setHighlight(index => event.key === 'ArrowDown' ? (index + 1) % matches.length : (index <= 0 ? matches.length - 1 : index - 1));
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (expanded && active) select(active);
            else if (!expanded) setOpen(true);
          }
        }}/>
      {secondary && <span id={id+'-identity'} className="pointer-events-none absolute bottom-1.5 left-9 right-10 truncate text-xs text-slate-600">{secondary}</span>}
      {(expanded ? query : allowClear && selected) && !disabled && <button type="button"
        aria-label={expanded ? 'Clear search' : 'Clear selection'} className="absolute right-1 top-1 h-10 w-8 rounded-lg text-slate-600 hover:bg-slate-200"
        onMouseDown={event => event.preventDefault()} onClick={() => { if (expanded) updateQuery(''); else onChange(''); input.current?.focus(); }}>×</button>}
    </div>
    {expanded && position && portalTarget && createPortal(<div ref={popup} style={position}
      className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
      <ul ref={list} id={id+'-options'} role="listbox" aria-label={resultsLabel} className="relative overflow-y-auto overscroll-contain p-1">
        {!loading && matches.map((option, index) => <li key={option.id} id={id+'-'+index} role="option" aria-selected={option.id === value}
          onMouseDown={event => event.preventDefault()} onClick={() => select(option)}
          className={`cursor-pointer rounded-lg px-3 py-2 ${highlight === index ? 'bg-blue-100' : 'hover:bg-slate-50'}`}>
          <span className="block break-words text-sm font-semibold text-slate-900">{option.primary}</span>
          {option.secondary && <span className="block break-all text-xs text-slate-600">{option.secondary}</span>}
        </li>)}
      </ul>
      {(loading || !matches.length) && <p role="status" className="px-3 pb-3 pt-1 text-sm text-slate-600">{loading ? 'Loading results…' : emptyMessage}</p>}
    </div>, portalTarget)}
  </div>;
}
