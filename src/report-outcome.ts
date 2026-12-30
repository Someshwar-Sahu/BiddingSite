import type Database from 'better-sqlite3';
import {eventOutcomeFor,type LotSettlementInput} from './auction-outcome.js';
import {auctionRules,decimalProduct,decimalSum,type AuctionType} from './auction-rules.js';
import {parseUtcTimestamp} from './auction-repository.js';

export function reportOutcome(db:Database.Database,id:string) {
  const type=db.prepare('SELECT auction_type FROM auctions WHERE id=?').pluck().get(id) as AuctionType;
  auctionRules(type);
  const lots=db.prepare('SELECT * FROM lots WHERE auction_id=? ORDER BY lot_number,id').all(id) as any[];
  const bids=db.prepare(`SELECT b.id bidId,b.vendor_id vendorId,v.company_name vendorName,b.amount,b.created_at timestamp
    FROM bids b LEFT JOIN vendors v ON v.id=b.vendor_id WHERE b.lot_id=? ORDER BY b.id`);
  const inputs:LotSettlementInput[]=lots.map(l=>({
    lotId:l.id,productName:l.product_name,quantity:l.quantity,uom:l.uom,reservePrice:l.reserve_price,
    bids:(bids.all(l.id) as any[]).map(b=>({...b,vendorName:b.vendorName||'Unknown bidder',timestamp:parseUtcTimestamp(b.timestamp)}))
  }));
  return {lots,outcome:eventOutcomeFor(type,id,inputs)};
}

export function offerTotal(lots:ReturnType<typeof eventOutcomeFor>['lots']){
  return lots.reduce((sum,l)=>decimalSum(sum,decimalProduct(l.leader?.amount??0,l.quantity)),0);
}
