import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { tenderStartInput, tenderStartIso } from '../types/tender-schedule';

const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const weekdays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const pad = (value: number) => String(value).padStart(2, '0');
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const asDay = (value: string) => new Date(`${value}T00:00:00Z`);
const dayLabel = (key: string) => `${key.slice(8, 10)} ${months[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
const control = 'h-9 min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60';

function shiftDay(key: string, days: number) {
  const date = asDay(key);
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

function shiftMonth(key: string, months: number) {
  const date = asDay(key);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(date.getTime());
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, last.getUTCDate()));
  return dateKey(date);
}

function parseDateEntry(value: string) {
  const parts = /^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i.exec(value.trim());
  if (!parts) return undefined;
  const [, day, month, year] = parts;
  const index = months.findIndex(name => name.toLowerCase() === month.toLowerCase());
  const date = `${year}-${pad(index + 1)}-${pad(Number(day))}`;
  return index >= 0 && tenderStartIso(`${date}T00:00`) ? date : undefined;
}

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
};

export function IstScheduleInput({ label, value, onChange, disabled }: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  const [open, setOpen] = useState(false);
  const [activeDate, setActiveDate] = useState('');
  const [entry, setEntry] = useState('');
  const [entryError, setEntryError] = useState('');
  const selected = tenderStartIso(value) ? value.slice(0, 10) : '';
  const hour = selected ? Number(value.slice(11, 13)) : 0;
  const minute = selected ? value.slice(14, 16) : '00';
  const period = hour < 12 ? 'AM' : 'PM';
  const month = activeDate.slice(0, 7);
  const monthStart = month ? `${month}-01` : '';
  const lead = monthStart ? (asDay(monthStart).getUTCDay() + 6) % 7 : 0;
  const lastDay = monthStart ? asDay(shiftDay(shiftMonth(monthStart, 1), -1)).getUTCDate() : 0;

  useEffect(() => {
    const element = popup.current;
    if (!element) return;
    const handleToggle = () => setOpen(element.matches(':popover-open'));
    element.addEventListener('toggle', handleToggle);
    return () => element.removeEventListener('toggle', handleToggle);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      const panel = popup.current;
      if (!anchor || !panel) return;
      const width = Math.min(304, window.innerWidth - 16);
      const height = window.innerHeight - 16;
      panel.style.width = `${width}px`;
      panel.style.maxHeight = `${height}px`;
      const contentHeight = Math.min(panel.scrollHeight + 2, height);
      const below = anchor.bottom + 6;
      const above = anchor.top - contentHeight - 6;
      const top = below + contentHeight <= window.innerHeight - 8 ? below : Math.max(8, above);
      panel.style.top = `${top}px`;
      panel.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open, month, entryError]);

  useLayoutEffect(() => {
    if (open && focusDay.current) {
      popup.current?.querySelector<HTMLButtonElement>(`[data-date="${activeDate}"]`)?.focus({preventScroll:true});
      focusDay.current = false;
    }
  }, [open, activeDate]);

  function close() {
    popup.current?.hidePopover();
    trigger.current?.focus();
  }

  function prepareCalendar() {
    if (popup.current?.matches(':popover-open')) return;
    const date = selected || tenderStartInput(new Date().toISOString()).slice(0, 10);
    setActiveDate(date);
    setEntry(selected ? dayLabel(selected) : '');
    setEntryError('');
    focusDay.current = true;
  }

  function selectDate(date: string) {
    if (date !== selected) onChange(`${date}T${pad(hour)}:${minute}`);
    close();
  }

  function applyEntry() {
    const date = parseDateEntry(entry);
    if (!date) { setEntryError('Enter a valid date such as 17 Dec 2026.'); return; }
    selectDate(date);
  }

  function selectTime(displayHour: string, minutes: string, dayPeriod: string) {
    const hour24 = Number(displayHour) % 12 + (dayPeriod === 'PM' ? 12 : 0);
    const next = `${selected}T${pad(hour24)}:${minutes}`;
    if (next !== value.slice(0, 16)) onChange(next);
  }

  function navigateDays(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const weekday = (asDay(day).getUTCDay() + 6) % 7;
    let next: string;
    switch (event.key) {
      case 'ArrowLeft': next = shiftDay(day, -1); break;
      case 'ArrowRight': next = shiftDay(day, 1); break;
      case 'ArrowUp': next = shiftDay(day, -7); break;
      case 'ArrowDown': next = shiftDay(day, 7); break;
      case 'Home': next = shiftDay(day, -weekday); break;
      case 'End': next = shiftDay(day, 6 - weekday); break;
      case 'PageUp': next = shiftMonth(day, event.shiftKey ? -12 : -1); break;
      case 'PageDown': next = shiftMonth(day, event.shiftKey ? 12 : 1); break;
      default: return;
    }
    event.preventDefault();
    moveCalendar(next, true);
  }

  function moveCalendar(next: string, moveFocus = false) {
    if (!tenderStartIso(`${next}T00:00`) || next === activeDate) return;
    focusDay.current = moveFocus;
    setActiveDate(next);
  }

  const displayHour = pad(hour % 12 || 12);
  return <div role="group" aria-labelledby={`${id}-label`} className="min-w-0 space-y-1">
    <div id={`${id}-label`} className="text-xs font-bold text-slate-700">{label}</div>
    <button ref={trigger} type="button" disabled={disabled} popoverTarget={`${id}-calendar`} onClick={prepareCalendar}
      aria-label={selected ? `Date: ${dayLabel(selected)}` : 'Choose date'}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={`${id}-calendar`}
      className={`${control} flex w-full items-center justify-between gap-1`}>
      <span>{selected ? dayLabel(selected) : 'Choose date'}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 shrink-0 text-slate-500">
        <rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>
      </svg>
    </button>
    <div role="group" aria-label="Time in IST" className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-1">
      <select aria-label="Hour" disabled={disabled || !selected} value={displayHour} className={`${control} w-full appearance-none px-0.5 text-center hover:border-blue-500`}
        onChange={event => selectTime(event.target.value, minute, period)}>
        {Array.from({length:12}, (_, i) => pad(i + 1)).map(value => <option key={value}>{value}</option>)}
      </select>
      <span aria-hidden="true" className="font-bold text-slate-700">:</span>
      <select aria-label="Minute" disabled={disabled || !selected} value={minute} className={`${control} w-full appearance-none px-0.5 text-center hover:border-blue-500`}
        onChange={event => selectTime(displayHour, event.target.value, period)}>
        {Array.from({length:60}, (_, i) => pad(i)).map(value => <option key={value}>{value}</option>)}
      </select>
      <select aria-label="AM or PM" disabled={disabled || !selected} value={period} className={`${control} w-full appearance-none px-0.5 text-center hover:border-blue-500`}
        onChange={event => selectTime(displayHour, minute, event.target.value)}>
        <option>AM</option><option>PM</option>
      </select>
      <abbr title="India Standard Time" className="text-xs font-bold text-slate-700 no-underline">IST</abbr>
    </div>
    <div id={`${id}-calendar`} ref={popup} popover="auto" role="dialog" aria-label="Choose schedule date"
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}
      className="fixed inset-auto m-0 overflow-auto rounded-xl border border-slate-300 bg-white p-3 text-xs text-slate-900 shadow-xl">
      {monthStart && <>
        <div className="mb-2 flex items-center justify-between gap-1">
          <button type="button" aria-label="Previous year" onClick={() => moveCalendar(shiftMonth(activeDate, -12))} className={control}>«</button>
          <button type="button" aria-label="Previous month" onClick={() => moveCalendar(shiftMonth(activeDate, -1))} className={control}>‹</button>
          <p aria-live="polite" className="text-center font-bold">{months[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}</p>
          <button type="button" aria-label="Next month" onClick={() => moveCalendar(shiftMonth(activeDate, 1))} className={control}>›</button>
          <button type="button" aria-label="Next year" onClick={() => moveCalendar(shiftMonth(activeDate, 12))} className={control}>»</button>
        </div>
        <table role="grid" aria-label="Calendar dates" className="w-full table-fixed text-center">
          <thead><tr>{weekdays.map(day => <th key={day} scope="col" className="pb-1 text-slate-600">{day}</th>)}</tr></thead>
          <tbody>{Array.from({length:Math.ceil((lead + lastDay) / 7)}, (_, week) => <tr key={week}>
            {Array.from({length:7}, (_, column) => {
              const day = week * 7 + column - lead + 1;
              if (day < 1 || day > lastDay) return <td key={column} />;
              const date = `${month}-${pad(day)}`;
              return <td key={column} aria-selected={date === selected}>
                <button type="button" aria-label={dayLabel(date)} data-date={date} tabIndex={date === activeDate ? 0 : -1}
                  onKeyDown={event => navigateDays(event, date)} onClick={() => selectDate(date)}
                  className={`h-8 w-full rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 ${date === selected ? 'bg-blue-700 text-white' : 'hover:bg-blue-50'}`}>{day}</button>
              </td>;
            })}
          </tr>)}</tbody>
        </table>
        <label htmlFor={`${id}-entry`} className="mt-2 block font-semibold text-slate-700">Enter a date</label>
        <div className="mt-1 flex gap-1.5">
          <input id={`${id}-entry`} type="text" placeholder="DD Mon YYYY" value={entry} autoComplete="off" spellCheck={false}
            aria-invalid={Boolean(entryError)} aria-describedby={entryError ? `${id}-error` : undefined}
            onChange={event => { setEntry(event.target.value); setEntryError(''); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyEntry(); } }}
            className={`${control} flex-1 font-normal`} />
          <button type="button" onClick={applyEntry} className={`${control} shrink-0`}>Use date</button>
        </div>
        {entryError && <p id={`${id}-error`} role="alert" className="mt-1 text-red-800">{entryError}</p>}
        <div className="mt-2 flex justify-between gap-2">
          <button type="button" disabled={!selected} onClick={() => {onChange(''); close();}} className="font-semibold text-blue-800 disabled:opacity-50">Clear date</button>
          <button type="button" onClick={close} className="font-semibold text-slate-700">Close calendar</button>
        </div>
      </>}
    </div>
  </div>;
}
