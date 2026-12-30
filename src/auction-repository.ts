import {finishVisits} from './participation.js';
import {logOperation} from './operations-log.js';
import Database from 'better-sqlite3';
import {enabledType} from './auction-lifecycle.js';
import {evaluateAntiSniping} from './auction-timer.js';
import {refreshActiveInvitations} from './auction-invitations.js';
import { evaluateBid } from './bid-calculator.js';
import { auctionRules } from './auction-rules.js';
import type { Server } from 'socket.io';
import { persistNotification, publishNotification } from './notifications.js';
import { responsibleRecipient } from './responsibility.js';

export interface LotRow {
  id: string;
  auction_id: string;
  lot_number: number;
  auction_type?: 'reverse'|'forward';
  product_name: string;
  category?: string;
  quantity: number;
  uom: string;
  start_price: number;
  reserve_price: number;
  bid_decrement: number;
  current_lowest_bid: number | null;
  current_l1_vendor_id: string | null;
  current_l1_vendor_name?: string | null;
  status: string;
}

export function parseUtcTimestamp(ts?: string | null): Date {
  if (!ts) return new Date(0);
  const trimmed = ts.trim();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  return new Date(normalized);
}

/**
 * Atomically transitions an expired/ended auction to 'ended' and closes all of its lots.
 */
export function closeExpiredAuction(db: Database.Database, auctionId: string, io?: Server): boolean {
  const closeTx = db.transaction(() => {
    const res = db
      .prepare("UPDATE auctions SET status = 'ended' WHERE id = ? AND status IN ('live','extended')")
      .run(auctionId);
    db.prepare("UPDATE lots SET status = 'closed' WHERE auction_id = ? AND status != 'closed' AND EXISTS (SELECT 1 FROM auctions WHERE id = ? AND status IN ('ended','cancelled'))").run(auctionId, auctionId);
    if(res.changes) finishVisits(db,auctionId,Math.min(Date.now(),parseUtcTimestamp(db.prepare('SELECT current_end FROM auctions WHERE id=?').pluck().get(auctionId) as string).getTime()));
    return {changed:res.changes > 0, notice:res.changes ? auctionNotice(db,auctionId,'ended') : null};
  });
  const {changed,notice}=closeTx();
  if(changed && process.env.NODE_ENV==='production'){
    const record=()=>logOperation({event:'auction',status:'ended',auctionId});
    if(!db.inTransaction)record();
    else queueMicrotask(()=>{
      if(db.open && db.prepare("SELECT 1 FROM auctions WHERE id=? AND status='ended'").get(auctionId))record();
    });
  }
  if (io && notice) {
    // Admin control can invoke expiry inside its own transaction. Only broadcast committed rows.
    if (db.inTransaction) queueMicrotask(()=>{
      if (db.open && db.prepare('SELECT 1 FROM notifications WHERE id=?').get(notice.record.id))
        publishNotification(io,notice);
    });
    else publishNotification(io,notice);
  }
  return changed;
}

function auctionNotice(db:Database.Database,id:string,state:'live'|'ended') {
  const event=db.prepare('SELECT customer_org_id,auction_type FROM auctions WHERE id=? AND responsible_user_id IS NOT NULL').get(id) as {customer_org_id:string;auction_type:string}|undefined;
  const org=event?.customer_org_id;
  if (typeof org!=='string') return null;
  const target=responsibleRecipient(db,org,'auction',id);
  if (!target.recipient_user_ids.length) return null;
  return persistNotification(db,{recipient_role:'customer',...target,
    type:state==='live'?'auction_live':'auction_concluded',reference_id:id,
    title:(event?.auction_type==='forward'?'Sale':'Purchase')+' auction '+(state==='live'?'started':'ended')+': '+id,
    message:state==='live'?'Bidding is now open.':'Bidding has closed. Open the auction for details.',
    target_url:'/customer/auctions/'+encodeURIComponent(id),dedupeKey:JSON.stringify(['automatic',id,state])});
}

export function markAuctionLive(db:Database.Database,id:string,io:Server) {
  const result=db.transaction(()=>{
    const row=db.prepare("SELECT scheduled_start,current_end FROM auctions WHERE id=? AND status='scheduled' AND reschedule_required=0").get(id) as {scheduled_start:string;current_end:string}|undefined;
    const now=Date.now();
    if(!row || !(parseUtcTimestamp(row.scheduled_start).getTime()<=now && parseUtcTimestamp(row.current_end).getTime()>now))
      return {changed:false,notice:null};
    const updated=db.prepare("UPDATE auctions SET status='live',actual_start=? WHERE id=? AND status='scheduled'").run(new Date(now).toISOString(),id);
    if(updated.changes) db.prepare('UPDATE room_visits SET live_since=?,last_seen=? WHERE auction=? AND departed IS NULL').run(now,now,id);
    return {changed:updated.changes>0,notice:updated.changes ? auctionNotice(db,id,'live') : null};
  }).immediate();
  if(result.changed)logOperation({event:'auction',status:'started',auctionId:id});
  publishNotification(io,result.notice);
  return result.changed;
}

/**
 * Strips confidential buyer reserve ceiling (`reserve_price`) and competitor identity before sending lot state to bidders.
 */
export function sanitizeLotsForVendor(lots: LotRow[], viewerVendorId?: string): Omit<LotRow, 'reserve_price'>[] {
  return lots.map(({ reserve_price: _hiddenReserve, ...rest }) => ({
    ...rest,
    current_l1_vendor_id:
      viewerVendorId && rest.current_l1_vendor_id === viewerVendorId ? rest.current_l1_vendor_id : null,
    current_l1_vendor_name:
      viewerVendorId && rest.current_l1_vendor_id === viewerVendorId ? rest.current_l1_vendor_name : null,
  }));
}

export class AuctionRepository {
  constructor(private db: Database.Database) {}

  /**
   * Places a bid atomically inside a database transaction.
   * The bid, leader, deadline and invitation refresh commit together.
   */
  placeBid(lotId: string, vendorId: string, amount: number, roomId?: string) {
    const transaction = this.db.transaction(() => {
      // 1. Fetch current lot state along with parent auction status and current end time
      const lot = this.db
        .prepare(`
          SELECT l.*, a.status as auction_status, a.current_end, a.scheduled_start, a.bid_visibility, a.auction_type,
            a.scheduled_end,a.anti_sniping_minutes,a.extension_step_minutes,a.max_buffer_minutes
          FROM lots l
          JOIN auctions a ON l.auction_id = a.id
          WHERE l.id = ?
        `)
        .get(lotId) as {status:string; start_price:number; bid_step:number; current_best_bid:number|null;
          auction_id:string; current_leading_bidder_id:string|null; auction_type:string;
          bid_visibility:string; auction_status:string; current_end:string; scheduled_start:string;
          scheduled_end:string; anti_sniping_minutes:number; extension_step_minutes:number; max_buffer_minutes:number} | undefined;

      if (!lot) throw new Error('Procurement lot not found.');
      if (roomId !== undefined && roomId !== lot.auction_id) throw new Error('Lot does not belong to this auction.');
      if (!enabledType(this.db,lot.auction_type)) throw new Error('Sale bidding is not enabled.');

      // Strict Enterprise Guard 0: Submitting supplier must exist and be KYC-approved
      const vendor = this.db.prepare('SELECT status FROM vendors WHERE id = ? AND approval_revoked=0').get(vendorId) as
        | { status: string }
        | undefined;
      if (!vendor || vendor.status !== 'approved') {
        throw new Error('Only KYC-approved suppliers may place bids.');
      }

      // Strict Enterprise Guard 1: Auction must be actively in live or extended state
      if (lot.auction_status !== 'live' && lot.auction_status !== 'extended') {
        throw new Error(`Bidding is strictly closed. Auction is currently in "${lot.auction_status}" status.`);
      }

      // Strict Enterprise Guard 2: Auction clock must not have expired
      const now = new Date();
      const end = parseUtcTimestamp(lot.current_end);
      if (!(now >= parseUtcTimestamp(lot.scheduled_start))) throw new Error('Auction has not started.');
      if (!(now < end)) {
        throw new Error('Bidding window has expired. No further bids are accepted.');
      }

      // Strict Enterprise Guard 3: Lot must not be individually closed
      if (lot.status === 'closed') throw new Error('Lot is closed for bidding.');

      // 2. Validate bid using our Bid Calculator logic
      const blind=lot.bid_visibility==='rank_only';
      const aggregate = lot.auction_type==='forward'?'MAX':'MIN';
      const own=blind ? this.db.prepare(`SELECT ${aggregate}(amount) FROM bids WHERE lot_id=? AND vendor_id=?`).pluck().get(lotId,vendorId) as number|null : null;
      const auctionType = lot.auction_type;
      const validation = evaluateBid(amount, {
        auctionType,
        startPrice: lot.start_price,
        currentBestBid: lot.current_best_bid,
        bidStep: lot.bid_step,
        ...(blind ? {visibility: 'rank_only', personalBestBid: own} : {visibility: 'price_rank'}),
      });

      if (!validation.isValid) {
        throw new Error(validation.reason);
      }

      // 3. Insert into immutable bids audit table
      this.db
        .prepare('INSERT INTO bids (lot_id, vendor_id, amount) VALUES (?, ?, ?)')
        .run(lotId, vendorId, amount);

      // 4. Only a strict improvement changes the leader, even in rank-only rooms.
      const {leading} = validation;
      if(leading) this.db
        .prepare('UPDATE lots SET current_best_bid = ?, current_leading_bidder_id = ? WHERE id = ?')
        .run(amount, vendorId, lotId);

      const extension=evaluateAntiSniping({
        scheduledStartTime:parseUtcTimestamp(lot.scheduled_start),
        scheduledEndTime:parseUtcTimestamp(lot.scheduled_end),
        antiSnipingTriggerMinutes:lot.anti_sniping_minutes,
        extensionStepMinutes:lot.extension_step_minutes,
        maxBufferMinutes:lot.max_buffer_minutes,
      },end,now);
      if (extension.extended) {
        this.db.prepare("UPDATE auctions SET current_end=?,status='extended' WHERE id=?")
          .run(extension.newEndTime.toISOString(),lot.auction_id);
        refreshActiveInvitations(this.db,lot.auction_id);
      }
      const nextLimit = auctionRules(auctionType).nextLimit(amount,lot.bid_step);
      if (!Number.isFinite(nextLimit) || nextLimit===amount) throw new Error('Bid step exceeds numeric precision');
      return {
        success: true,
        leading,blind,auctionType,extension,nextLimit,
        previousLeader:lot.current_leading_bidder_id,
        lotId,
        amount,
        vendorId,
        ...(auctionType==='reverse'?{newMaxAllowedBid:nextLimit}:{newMinAllowedBid:nextLimit}),
      };
    });

    return transaction.immediate();
  }

  getLotsForAuction(auctionId: string): LotRow[] {
    return this.db
      .prepare(`
        SELECT l.id,l.auction_id,l.lot_number,l.product_name,l.category,l.quantity,l.uom,
          l.start_price,l.reserve_price,l.specifications,l.status,l.created_at,a.auction_type,
          l.bid_step AS bid_decrement,l.current_best_bid AS current_lowest_bid,
          l.current_leading_bidder_id AS current_l1_vendor_id,v.company_name AS current_l1_vendor_name
        FROM lots l JOIN auctions a ON a.id=l.auction_id
        LEFT JOIN vendors v ON l.current_leading_bidder_id=v.id
        WHERE l.auction_id = ? 
        ORDER BY l.lot_number ASC
      `)
      .all(auctionId) as LotRow[];
  }
}
