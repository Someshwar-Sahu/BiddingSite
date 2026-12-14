import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { getAuctionTimerState, type AuctionTimerConfig } from '../auction-timer.js';
import { parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';
import {emitScopedAuctionStatus} from './auction-events.js';
import {publishCreditLifecycle,startAuthorizedAuction} from '../billing/auction-finance.js';
import {publishNotification} from '../notifications.js';
import {scheduleOperationalInvitations,deliverOperationalInvitation} from '../auction-invitations.js';
import {deliverCancellationEmail} from '../billing/cancellations.js';

export function startAuctionTicker(io: SocketIOServer, db: Database.Database): NodeJS.Timeout {
  let lastLifecycle=0;
  let delivering=false;
  const ticker = setInterval(() => {
    if (!db.open) {
      clearInterval(ticker);
      return;
    }

    const now=Date.now();
    const lifecycle=now-lastLifecycle>=30_000;
    if (lifecycle) {
      lastLifecycle=now;
      for (const note of publishCreditLifecycle(db,now)) publishNotification(io,note);
    }
    const activeAuctions = db
      .prepare("SELECT * FROM auctions WHERE status IN ('live', 'extended', 'scheduled')")
      .all() as any[];

    if (activeAuctions.length > 0) {
      for (const peer of io.sockets.sockets.values()) peer.data.revalidateRealtimeAccess?.();
    }

    for (const auction of activeAuctions) {
      const config: AuctionTimerConfig = {
        scheduledStartTime: parseUtcTimestamp(auction.scheduled_start),
        scheduledEndTime: parseUtcTimestamp(auction.scheduled_end),
        antiSnipingTriggerMinutes: auction.anti_sniping_minutes,
        extensionStepMinutes: auction.extension_step_minutes,
        maxBufferMinutes: auction.max_buffer_minutes,
      };
      const state = getAuctionTimerState(config, parseUtcTimestamp(auction.current_end));
      let status=auction.status;
      if (status==='scheduled'&&(lifecycle||state.status!=='scheduled')) {
        const result=startAuthorizedAuction(db,auction.id,now);
        for (const note of result.notices) publishNotification(io,note);
        if (result.started) {
          status='live';
          io.to(`auction:${auction.id}`).emit('auction_started',{auctionId:auction.id});
          emitScopedAuctionStatus(io,db,auction.id,auction.customer_org_id,'live');
        }
        scheduleOperationalInvitations(db,auction.id);
      }

      const remaining=status==='scheduled'&&state.status!=='scheduled'?0:state.remainingSeconds;
      const hours = Math.floor(remaining / 3600);
      const minutes = Math.floor((remaining % 3600) / 60);
      const seconds = remaining % 60;
      const formattedTime = `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;

      if (state.status === 'ended' && status!=='scheduled' && closeExpiredAuction(db, auction.id)) {
        status='ended';
        io.to(`auction:${auction.id}`).emit('auction_ended', { auctionId: auction.id });
        emitScopedAuctionStatus(io, db, auction.id, auction.customer_org_id, 'ended');
      }

      io.to(`auction:${auction.id}`).emit('clock_tick', {
        remainingSeconds: remaining,
        scheduledStart: auction.scheduled_start,
        formattedTime,
        status,
        isHardStopReached: status!=='scheduled'&&state.isHardStopReached,
      });
    }
    if (!delivering&&(process.env.RESEND_API_KEY||(process.env.SMTP_USER&&process.env.SMTP_PASS))) {
      delivering=true;
      void Promise.allSettled([deliverOperationalInvitation(db),deliverCancellationEmail(db)])
        .then(results=>{if (results.some(result=>result.status==='rejected')) console.warn('Auction email delivery will retry.');})
        .finally(()=>{delivering=false;});
    }
  }, 1000);

  ticker.unref?.();
  return ticker;
}
