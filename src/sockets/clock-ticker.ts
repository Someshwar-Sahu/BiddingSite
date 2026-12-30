import {heartbeat} from '../participation.js';
import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { getAuctionTimerState, type AuctionTimerConfig } from '../auction-timer.js';
import { parseUtcTimestamp, closeExpiredAuction, markAuctionLive } from '../auction-repository.js';
import {emitScopedAuctionStatus} from './auction-events.js';
import {recoverSchedules} from '../schedule-changes.js';

// Relative time keeps the display independent of the device's time zone and clock.
export function roomClock(auction:{status:string;scheduled_start:string;current_end:string;reschedule_required?:number}, now=Date.now()){
  if(auction.reschedule_required || !['scheduled','live','extended'].includes(auction.status)) return undefined;
  const deadline=parseUtcTimestamp(auction.status==='scheduled'?auction.scheduled_start:auction.current_end);
  const remainingMs=Math.max(0,deadline.getTime()-now);
  return {remainingMs,remainingSeconds:Math.floor(remainingMs/1000),scheduledStart:auction.scheduled_start,status:auction.status};
}

export function clockDue(previous:{key:string;at:number}|undefined,key:string,now:number){
  return !previous || previous.key!==key || now<previous.at || now-previous.at>=15000;
}

export function startAuctionTicker(io: SocketIOServer, db: Database.Database): NodeJS.Timeout {
  const clocks=new Map<string,{key:string;at:number}>();
  const active=db.prepare(`SELECT id,customer_org_id,status,scheduled_start,scheduled_end,current_end,
    anti_sniping_minutes,extension_step_minutes,max_buffer_minutes,reschedule_required
    FROM auctions WHERE status IN ('live','extended','scheduled') AND coalesce(reschedule_required,0)=0`);
  let nextHeartbeat=0;
  const ticker = setInterval(() => {
    if (!db.open) {
      clearInterval(ticker);
      return;
    }

    const activeAuctions = active.all() as any[];
    const now=Date.now();
    if(now>=nextHeartbeat || now<nextHeartbeat-5000){
      heartbeat(db);
      nextHeartbeat=now+5000;
    }
    const watching=new Set<string>();

    for (const auction of activeAuctions) {
      const room='auction:'+auction.id;
      const members=io.sockets.adapter.rooms.get(room);
      if(members?.size) watching.add(room);
      const scheduledStartTime=parseUtcTimestamp(auction.scheduled_start);
      const currentEnd=parseUtcTimestamp(auction.current_end);
      const transitionDue=now>=(auction.status==='scheduled'?scheduledStartTime:currentEnd).getTime();
      // Evaluate every deadline even with no viewers. Avoid building a full
      // timer for an unchanged room between synchronizations.
      if(!transitionDue){
        if(!members?.size) continue;
        const key=[auction.status,auction.scheduled_start,auction.current_end].join('|');
        if(!clockDue(clocks.get(room),key,now)) continue;
      }
      const config: AuctionTimerConfig = {
        scheduledStartTime,
        scheduledEndTime: parseUtcTimestamp(auction.scheduled_end),
        antiSnipingTriggerMinutes: auction.anti_sniping_minutes,
        extensionStepMinutes: auction.extension_step_minutes,
        maxBufferMinutes: auction.max_buffer_minutes,
      };
      const state = getAuctionTimerState(config,currentEnd,new Date(now));
      if(state.status==='ended' && auction.status==='scheduled'){
        recoverSchedules(db,Date.now(),true);
        emitScopedAuctionStatus(io,db,auction.id,auction.customer_org_id,'scheduled');
        continue;
      }

      // 1. Transition SCHEDULED -> LIVE before announcing a live room to clients.
      // Otherwise the UI can enable Submit Bid one tick before the DB permits it.
      if (state.status === 'live' && auction.status === 'scheduled') {
        if (!markAuctionLive(db,auction.id,io)) continue;
        emitScopedAuctionStatus(io, db, auction.id, auction.customer_org_id, 'live');
        io.to(`auction:${auction.id}`).emit('auction_started', { auctionId: auction.id });
        auction.status='live';
      }

      // 2. Transition LIVE -> ENDED when timer expires (Atomically closes lots)
      if (state.status === 'ended' && auction.status !== 'ended') {
        if (!closeExpiredAuction(db, auction.id,io)) continue;
        emitScopedAuctionStatus(io, db, auction.id, auction.customer_org_id, 'ended');
        io.to(`auction:${auction.id}`).emit('auction_ended', { auctionId: auction.id });
        auction.status='ended';
      }

      if(!members?.size) continue;
      const key=[auction.status,auction.scheduled_start,auction.current_end].join('|');
      for(const id of members) io.sockets.sockets.get(id)?.data.revalidateRealtimeAccess?.();
      if(!members.size) continue;
      clocks.set(room,{key,at:now});
      io.to(room).emit('clock_tick', {
        ...(roomClock(auction)??{remainingSeconds:0,remainingMs:0,status:auction.status}),
        isHardStopReached: state.isHardStopReached,
      });
    }
    for(const room of clocks.keys()) if(!watching.has(room)) clocks.delete(room);
  }, 1000);

  ticker.unref?.();
  return ticker;
}
