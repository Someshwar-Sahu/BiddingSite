import {auctionRules,decimalSum,type AuctionType} from '../../../src/auction-rules';

export interface LiveLot {
  auction_type:AuctionType;
  rankOnly?:boolean;
  current_lowest_bid?:number|null;
  myLastBid?:number|null;
  start_price:number;
  bid_decrement:number;
}

// During the portal transition, both directions still use the original JSON keys.
export function nextBidLimit(lot:LiveLot) {
  const rules=auctionRules(lot.auction_type);
  const best=lot.rankOnly ? lot.myLastBid : lot.current_lowest_bid;
  return best==null ? lot.start_price : rules.nextLimit(best,lot.bid_decrement);
}

export function allowed(type:AuctionType,amount:number,limit:number) {
  return Number.isFinite(amount) && amount>0 && auctionRules(type).meetsLimit(amount,limit);
}

export function stepAmount(lot:LiveLot,value:number,direction:1|-1) {
  const candidate=decimalSum(value,direction*lot.bid_decrement);
  return allowed(lot.auction_type,candidate,nextBidLimit(lot)) ? candidate : null;
}
