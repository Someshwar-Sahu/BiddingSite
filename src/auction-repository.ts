import {finishVisits} from './participation.js';
import Database from 'better-sqlite3';
import { validateBid } from './bid-calculator.js';
import type { Server } from 'socket.io';
import { persistNotification, publishNotification } from './notifications.js';
import { responsibleRecipient } from './responsibility.js';

export interface LotRow {
  id: string;
  auction_id: string;
  lot_number: number;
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
  const org=db.prepare('SELECT customer_org_id FROM auctions WHERE id=? AND responsible_user_id IS NOT NULL').pluck().get(id);
  if (typeof org!=='string') return null;
  const target=responsibleRecipient(db,org,'auction',id);
  if (!target.recipient_user_ids.length) return null;
  return persistNotification(db,{recipient_role:'customer',...target,
    type:state==='live'?'auction_live':'auction_concluded',reference_id:id,
    title:'Auction '+(state==='live'?'started':'ended')+': '+id,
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
   * If valid, updates the lot's lowest bid and L1 vendor simultaneously.
   */
  placeBid(lotId: string, vendorId: string, amount: number) {
    const transaction = this.db.transaction(() => {
      // 1. Fetch current lot state along with parent auction status and current end time
      const lot = this.db
        .prepare(`
          SELECT l.*, a.status as auction_status, a.current_end, a.scheduled_start, a.bid_visibility
          FROM lots l
          JOIN auctions a ON l.auction_id = a.id
          WHERE l.id = ?
        `)
        .get(lotId) as (LotRow & { bid_visibility:string; auction_status: string; current_end: string; scheduled_start: string }) | undefined;

      if (!lot) throw new Error('Procurement lot not found.');

      // Strict Enterprise Guard 0: Submitting supplier must exist and be KYC-approved
      const vendor = this.db.prepare('SELECT status FROM vendors WHERE id = ?').get(vendorId) as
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
      if (now >= parseUtcTimestamp(lot.current_end)) {
        throw new Error('Bidding window has expired. No further bids are accepted.');
      }

      // Strict Enterprise Guard 3: Lot must not be individually closed
      if (lot.status === 'closed') throw new Error('Lot is closed for bidding.');

      // 2. Validate bid using our Bid Calculator logic
      const blind=lot.bid_visibility==='rank_only';
      const own=blind ? this.db.prepare('SELECT min(amount) FROM bids WHERE lot_id=? AND vendor_id=?').pluck().get(lotId,vendorId) as number|null : null;
      const validation = validateBid(amount, {
        startPrice: lot.start_price,
        currentLowestBid: blind ? own : lot.current_lowest_bid,
        bidDecrement: lot.bid_decrement,
      });

      if (!validation.isValid) {
        throw new Error(validation.reason);
      }

      // 3. Insert into immutable bids audit table
      this.db
        .prepare('INSERT INTO bids (lot_id, vendor_id, amount) VALUES (?, ?, ?)')
        .run(lotId, vendorId, amount);

      // 4. Update the lot's active L1 price and vendor
      const leading=lot.current_lowest_bid===null || amount<lot.current_lowest_bid;
      if(leading) this.db
        .prepare('UPDATE lots SET current_lowest_bid = ?, current_l1_vendor_id = ? WHERE id = ?')
        .run(amount, vendorId, lotId);

      return {
        success: true,
        leading,blind,
        lotId,
        amount,
        vendorId,
        newMaxAllowedBid: amount - lot.bid_decrement,
      };
    });

    return transaction.immediate();
  }

  getLotsForAuction(auctionId: string): LotRow[] {
    return this.db
      .prepare(`
        SELECT l.*, v.company_name as current_l1_vendor_name 
        FROM lots l 
        LEFT JOIN vendors v ON l.current_l1_vendor_id = v.id 
        WHERE l.auction_id = ? 
        ORDER BY l.lot_number ASC
      `)
      .all(auctionId) as LotRow[];
  }
}
