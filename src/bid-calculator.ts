import {auctionRules, type AuctionType} from './auction-rules.js';

export type BidContext = {
  auctionType: AuctionType;
  startPrice: number;
  bidStep: number;
  currentBestBid: number | null;
} & ({visibility: 'price_rank'} | {visibility: 'rank_only'; personalBestBid: number | null});

export function bidLimit(input: BidContext) {
  const rules = auctionRules(input.auctionType);
  const best = input.visibility === 'rank_only' ? input.personalBestBid : input.currentBestBid;
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  if ((input.visibility !== 'rank_only' && input.visibility !== 'price_rank') ||
      !positive(input.startPrice) || !positive(input.bidStep) ||
      (input.currentBestBid !== null && !positive(input.currentBestBid)) ||
      (best !== null && !positive(best))) throw new Error('Invalid bid configuration');
  const limit = best === null ? input.startPrice : rules.nextLimit(best, input.bidStep);
  if (!Number.isFinite(limit) || (best !== null && rules.compare(limit, best) >= 0)) {
    throw new Error('Bid step exceeds numeric precision');
  }
  return {bound: rules.bound, limit};
}

export function evaluateBid(amount: number, input: BidContext) {
  const {bound, limit} = bidLimit(input);
  const rules = auctionRules(input.auctionType);
  let reason: string | undefined;
  if (!Number.isFinite(amount) || amount <= 0) {
    reason = 'Bid amount must be a valid finite number greater than zero.';
  } else if (!rules.meetsLimit(amount, limit)) {
    const action = bound === 'maximum' ? 'exceeds' : 'is below';
    reason = `Bid ${action} ${bound} allowed bid of ₹${limit.toLocaleString('en-IN', {maximumSignificantDigits: 17})}.`;
  }
  const leading = !reason && (input.currentBestBid === null || rules.compare(amount, input.currentBestBid) < 0);
  return {isValid: !reason, bound, limit, leading, reason};
}

// Purchase compatibility for callers that already selected the applicable best.
export interface BidCalculationInput {
    startPrice: number;
    currentLowestBid: number | null;
    bidDecrement: number;
}

export interface BidValidationResult {
    isValid: boolean;
    maxAllowedBid: number;
    reason?: string;
}


function purchase(input: BidCalculationInput): BidContext {
  return {auctionType: 'reverse', visibility: 'price_rank', startPrice: input.startPrice,
    currentBestBid: input.currentLowestBid, bidStep: input.bidDecrement};
}

export function calculateMaxAllowedBid(input: BidCalculationInput): number {
  return bidLimit(purchase(input)).limit;
}

export function validateBid(amount: number, input: BidCalculationInput): BidValidationResult {
  const {isValid, limit, reason} = evaluateBid(amount, purchase(input));
  return reason ? {isValid, maxAllowedBid: limit, reason} : {isValid, maxAllowedBid: limit};
}
