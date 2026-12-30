import { useEffect, useState } from 'react';
import { secondsLeft } from '../types/room-clock';
import { tenderTimeLabel } from '../types/tender-schedule';

export function AuctionCountdown({ status, deadline, scheduledStart }: {
  status: string;
  deadline: number | null;
  scheduledStart?: string;
}) {
  const scheduled = status === 'scheduled';
  const active=scheduled || status==='live' || status==='extended';
  const [, redraw]=useState(0);
  useEffect(()=>{
    if(!active || deadline===null) return;
    let timer=0;
    function update(){
      window.clearTimeout(timer);
      if(document.hidden) return;
      redraw(n=>n+1);
      const ms=deadline!-performance.now();
      if(ms>0) timer=window.setTimeout(update,Math.ceil(ms%1000 || 1000));
    }
    update();
    document.addEventListener('visibilitychange',update);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',update);
    };
  },[deadline,active]);
  if(!active) return null;
  const remaining=secondsLeft(deadline);
  const time = remaining === null ? 'Synchronizing…' : remaining === 0 ?
    (scheduled ? 'Waiting for auction to start' : 'Awaiting auction closure') :
    `${Math.floor(remaining / 3600)}h ${String(Math.floor(remaining / 60) % 60).padStart(2, '0')}m ${String(remaining % 60).padStart(2, '0')}s`;
  const color = !scheduled && remaining !== null && remaining <= 120 ? 'bg-red-700 text-white' : 'bg-blue-950 text-blue-100';
  return <div role="timer" aria-label={scheduled ? 'Auction starts in' : 'Bidding ends in'}
    className={`rounded-xl border border-current px-3 py-1.5 text-xs ${color}`}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{scheduled ? 'Auction starts in' : 'Bidding ends in'}</span>
      <strong className="font-mono tabular-nums">{time}</strong>
    </div>
    {scheduled && scheduledStart && <div className="mt-0.5">{tenderTimeLabel(scheduledStart)}</div>}
  </div>;
}
