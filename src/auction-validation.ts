import {auctionRules, type AuctionType} from './auction-rules.js';

export function auctionNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string' || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return NaN;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}
type LotMode = 'auction' | 'historical_tender' | 'submitted_tender';

export function validLotsFor(type: AuctionType, lots: unknown, mode: LotMode = 'auction'): boolean {
  const rules = auctionRules(type);
  return Array.isArray(lots) && lots.length > 0 && lots.every(lot => {
    if (!lot || typeof lot.product_name !== 'string' || !lot.product_name.trim()) return false;
    // Legacy Purchase records use bid_decrement. Reject ambiguous payloads.
    if (lot.bid_decrement !== undefined && (type !== 'reverse' || lot.bid_step !== undefined)) return false;
    const step = lot.bid_step === undefined ? lot.bid_decrement : lot.bid_step;
    const omitted = (v: unknown) => mode !== 'auction' && (v === undefined ||
      (mode === 'historical_tender' && (v === null || v === '')));
    const reserve = auctionNumber(lot.reserve_price);
    const start = omitted(lot.start_price) ? reserve : auctionNumber(lot.start_price);
    return auctionNumber(lot.quantity) > 0 && reserve > 0 && start > 0 &&
      (omitted(step) || auctionNumber(step) > 0) && rules.meetsLimit(reserve, start);
  });
}

// Existing routes still consume bid_decrement until the storage migration.
// Do not accept a new field that a legacy writer would silently discard.
export function validAuctionLot(lot: any, tender = false): boolean {
  return lot?.bid_step === undefined &&
    validLotsFor('reverse', [lot], tender ? 'historical_tender' : 'auction');
}

export function validAuctionLots(lots: unknown, tender = false): boolean {
  return Array.isArray(lots) && lots.length > 0 && lots.every(lot => validAuctionLot(lot, tender));
}

export function validSubmittedTenderLots(lots: unknown): boolean {
  return validLotsFor('reverse', lots, 'submitted_tender') &&
    Array.isArray(lots) && lots.every(lot => lot.bid_step === undefined);
}

export function isTerminalAuction(status: string): boolean { return status === 'ended' || status === 'cancelled'; }

/** For COALESCE updates, SQL NULL preserves an omitted field. JSON null explicitly clears text. */
export function optionalTextUpdate(value: string | null | undefined): string | null {
  return value === undefined ? null : value ?? '';
}
