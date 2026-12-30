import {auctionRules, decimalProduct, decimalSum, type AuctionType} from './auction-rules.js';

export interface BidRecord {
  vendorId: string;
  vendorName: string;
  amount: number;
  timestamp: Date;
  bidId?: number; // Persisted sequence when timestamps are equal.
}

export interface LotSettlementInput {
  lotId: string;
  productName: string;
  quantity: number;
  uom: string;
  reservePrice: number;
  bids: BidRecord[];
}

export interface OutbidParticipant {
  vendorId: string;
  vendorName: string;
  bestBid: number;
}

export interface LotOutcomeSummary {
  lotId: string;
  productName: string;
  quantity: number;
  uom: string;
  reservePrice: number;
  status: 'reserve_met' | 'reserve_not_met' | 'no_bids';
  reserveMet: boolean;
  l1Winner: BidRecord | null;
  l2Standby: BidRecord | null;
  l2PriceDelta: number | null; // How much more expensive L2 was compared to L1
  unitSavings: number;
  totalSavings: number;
  uniqueBiddersCount: number;
  totalBidsCount: number;
  outbidVendors: OutbidParticipant[];
}

export interface EventOutcomeReport {
  auctionId: string;
  lots: LotOutcomeSummary[];
  totalEventSavings: number;
  reserveMetCount: number;
  reserveNotMetCount: number;
  noBidsCount: number;
}

// For historical records without IDs preserve input order on equal timestamps.
export function lotOutcomeFor(type: AuctionType, lot: LotSettlementInput) {
  const rules = auctionRules(type);
  type Entry = {bid: BidRecord; index: number};
  const best = new Map<string, Entry>();
  const useIds = lot.bids.every(bid => bid.bidId !== undefined);
  function compare(a: Entry, b: Entry) {
    return rules.compare(a.bid.amount, b.bid.amount) ||
      a.bid.timestamp.getTime() - b.bid.timestamp.getTime() ||
      (useIds ? a.bid.bidId! - b.bid.bidId! : a.index - b.index);
  }
  lot.bids.forEach((bid, index) => {
    const previous = best.get(bid.vendorId);
    const entry = {bid, index};
    if (!previous || compare(entry, previous) < 0) best.set(bid.vendorId, entry);
  });
  const ranks = Array.from(best.values()).sort(compare).map(({bid}, i) =>
    ({rank: rules.rankPrefix + (i + 1), bid}));
  const leader = ranks[0]?.bid ?? null;
  const runnerUp = ranks[1]?.bid ?? null;
  const reserveMet = !!leader && rules.meetsLimit(leader.amount, lot.reservePrice);
  const status: LotOutcomeSummary['status'] = !leader ? 'no_bids' :
    reserveMet ? 'reserve_met' : 'reserve_not_met';
  const gap = leader && runnerUp ? Math.abs(decimalSum(leader.amount, -runnerUp.amount)) : null;
  const unitImprovement = reserveMet ? Math.abs(decimalSum(leader.amount, -lot.reservePrice)) : 0;
  return {
    auctionType: type, lotId: lot.lotId, productName: lot.productName,
    quantity: lot.quantity, uom: lot.uom, reservePrice: lot.reservePrice,
    status, reserveMet, leader, runnerUp, gap, ranks, totalBidsCount: lot.bids.length,
    unitImprovement, totalImprovement: decimalProduct(unitImprovement, lot.quantity),
  };
}

export function eventOutcomeFor(type: AuctionType, auctionId: string, lots: LotSettlementInput[]) {
  auctionRules(type); // Also reject unknown types on an empty event.
  const summaries = lots.map(lot => lotOutcomeFor(type, lot));
  return {
    auctionType: type, auctionId, lots: summaries,
    totalImprovement: summaries.reduce((sum, lot) => decimalSum(sum, lot.totalImprovement), 0),
    reserveMetCount: summaries.filter(l => l.reserveMet).length,
    reserveNotMetCount: summaries.filter(l => l.status === 'reserve_not_met').length,
    noBidsCount: summaries.filter(l => l.status === 'no_bids').length,
  };
}

// Summaries consume the direction-correct leading price from the live projection
// or the reconstructed bid history. Sale proceeds are never treated as savings.
export function customerTotals(type:AuctionType,cancelled:boolean,lots:ReadonlyArray<{
  quantity:number;reserve_price:number;current_lowest_bid:number|null
}>) {
  const rules=auctionRules(type);
  let totalReserve=0,totalCommittedSpend=0,totalSavings=0,highestOfferTotal=0,metBaseline=0;
  for(const lot of lots){
    const {quantity,reserve_price:reserve,current_lowest_bid:bid}=lot;
    const baseline=decimalProduct(reserve,quantity);
    totalReserve=decimalSum(totalReserve,baseline);
    if(cancelled || bid==null || bid<=0) continue;
    const value=decimalProduct(bid,quantity);
    if(type==='forward') highestOfferTotal=decimalSum(highestOfferTotal,value);
    else {
      totalCommittedSpend=decimalSum(totalCommittedSpend,value);
      if(rules.meetsLimit(bid,reserve)){
        metBaseline=decimalSum(metBaseline,baseline);
        totalSavings=decimalSum(totalSavings,decimalSum(baseline,-value));
      }
    }
  }
  return {totalReserve,totalCommittedSpend,totalSavings,highestOfferTotal,
    savingsPercent:metBaseline>0?(100*totalSavings/metBaseline).toFixed(1):'0.0'};
}

// Compatibility adapters for historical Purchase callers.
function purchaseSummary(result: ReturnType<typeof lotOutcomeFor>): LotOutcomeSummary {
  const {lotId, productName, quantity, uom, reservePrice, status, reserveMet, totalBidsCount} = result;
  return {
    lotId, productName, quantity, uom, reservePrice, status, reserveMet, totalBidsCount,
    l1Winner: result.leader, l2Standby: result.runnerUp, l2PriceDelta: result.gap,
    unitSavings: result.unitImprovement, totalSavings: result.totalImprovement,
    uniqueBiddersCount: result.ranks.length,
    outbidVendors: result.ranks.slice(1).map(({bid}) =>
      ({vendorId: bid.vendorId, vendorName: bid.vendorName, bestBid: bid.amount})),
  };
}

export function computeLotOutcome(lot: LotSettlementInput): LotOutcomeSummary {
  return purchaseSummary(lotOutcomeFor('reverse', lot));
}

export function computeEventOutcome(auctionId: string, lots: LotSettlementInput[]): EventOutcomeReport {
  const result = eventOutcomeFor('reverse', auctionId, lots);
  return {
    auctionId, lots: result.lots.map(purchaseSummary), totalEventSavings: result.totalImprovement,
    reserveMetCount: result.reserveMetCount, reserveNotMetCount: result.reserveNotMetCount,
    noBidsCount: result.noBidsCount,
  };
}
