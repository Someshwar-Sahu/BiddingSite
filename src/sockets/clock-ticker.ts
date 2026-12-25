import {heartbeat} from '../participation.js';
import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { getAuctionTimerState, type AuctionTimerConfig } from '../auction-timer.js';
import { parseUtcTimestamp, closeExpiredAuction, markAuctionLive } from '../auction-repository.js';
import {emitScopedAuctionStatus} from './auction-events.js';
import {recoverSchedules} from '../schedule-changes.js';

export function startAuctionTicker(io: SocketIOServer, db: Database.Database): NodeJS.Timeout {
  const ticker = setInterval(() => {
    if (!db.open) {
      clearInterval(ticker);
      return;
    }

    const activeAuctions = db
      .prepare("SELECT * FROM auctions WHERE status IN ('live', 'extended', 'scheduled')")
      .all() as any[];
    heartbeat(db);

    if (activeAuctions.length > 0) {
      for (const peer of io.sockets.sockets.values()) peer.data.revalidateRealtimeAccess?.();
    }

    for (const auction of activeAuctions) {
      if(auction.reschedule_required) continue;
      const config: AuctionTimerConfig = {
        scheduledStartTime: parseUtcTimestamp(auction.scheduled_start),
        scheduledEndTime: parseUtcTimestamp(auction.scheduled_end),
        antiSnipingTriggerMinutes: auction.anti_sniping_minutes,
        extensionStepMinutes: auction.extension_step_minutes,
        maxBufferMinutes: auction.max_buffer_minutes,
      };
      const state = getAuctionTimerState(config, parseUtcTimestamp(auction.current_end));
      if(state.status==='ended' && auction.status==='scheduled'){
        recoverSchedules(db,Date.now(),true);
        emitScopedAuctionStatus(io,db,auction.id,auction.customer_org_id,'scheduled');
        continue;
      }

      const hours = Math.floor(state.remainingSeconds / 3600);
      const minutes = Math.floor((state.remainingSeconds % 3600) / 60);
      const seconds = state.remainingSeconds % 60;
      const formattedTime = `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;

      // 1. Transition SCHEDULED -> LIVE before announcing a live room to clients.
      // Otherwise the UI can enable Submit Bid one tick before the DB permits it.
      if (state.status === 'live' && auction.status === 'scheduled') {
        if (!markAuctionLive(db,auction.id,io)) continue;
        io.to(`auction:${auction.id}`).emit('auction_started', { auctionId: auction.id });
        emitScopedAuctionStatus(io, db, auction.id, auction.customer_org_id, 'live');
      }

      // 2. Transition LIVE -> ENDED when timer expires (Atomically closes lots)
      if (state.status === 'ended' && auction.status !== 'ended') {
        if (!closeExpiredAuction(db, auction.id,io)) continue;
        io.to(`auction:${auction.id}`).emit('auction_ended', { auctionId: auction.id });
        emitScopedAuctionStatus(io, db, auction.id, auction.customer_org_id, 'ended');
      }

      io.to(`auction:${auction.id}`).emit('clock_tick', {
        remainingSeconds: state.remainingSeconds,
        scheduledStart: auction.scheduled_start,
        formattedTime,
        status: state.status === 'live' && auction.status === 'extended' ? 'extended' : state.status,
        isHardStopReached: state.isHardStopReached,
      });
    }
  }, 1000);

  ticker.unref?.();
  return ticker;
}
