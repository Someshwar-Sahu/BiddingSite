import { tenderTimeLabel } from '../types/tender-schedule';

export function AuctionCountdown({ status, seconds, scheduledStart }: {
  status: string;
  seconds: number | null;
  scheduledStart?: string;
}) {
  const scheduled = status === 'scheduled';
  if (!scheduled && status !== 'live' && status !== 'extended') return null;
  const remaining = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds ?? 0)) : null;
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
