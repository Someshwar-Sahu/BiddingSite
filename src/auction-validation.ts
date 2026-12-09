export function auctionNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string' || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return NaN;
  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}
/** Shared lot constraints. Tender drafts may omit start/decrement; conversion uses these defaults. */
export function validAuctionLot(lot: any, tender = false): boolean {
  if (!lot || typeof lot.product_name !== 'string' || !lot.product_name.trim()) return false;
  const positive = (value: unknown) => auctionNumber(value) > 0;
  const start = tender && (lot.start_price == null || lot.start_price === '') ? lot.reserve_price : lot.start_price;
  const decrement = tender && (lot.bid_decrement == null || lot.bid_decrement === '') ? 5 : lot.bid_decrement;
  return positive(lot.quantity) && positive(lot.reserve_price) && positive(start) && positive(decrement) && Number(start) >= Number(lot.reserve_price);
}
export function validAuctionLots(lots: unknown, tender = false): boolean {
  return Array.isArray(lots) && lots.length > 0 && lots.every(lot => validAuctionLot(lot, tender));
}
// Historical tender rows accepted empty optional values. New input may omit optional
// starting price or decrement, but an explicit blank or invalid value is rejected.
export function validSubmittedTenderLots(lots: unknown): boolean {
  return Array.isArray(lots) && lots.length > 0 && lots.every(lot => {
    if (!validAuctionLot(lot, true)) return false;
    return ['start_price', 'bid_decrement'].every(key => lot[key] === undefined || auctionNumber(lot[key]) > 0);
  });
}

export function isTerminalAuction(status: string): boolean { return status === 'ended' || status === 'cancelled'; }

/** For COALESCE updates, SQL NULL preserves an omitted field. JSON null explicitly clears text. */
export function optionalTextUpdate(value: string | null | undefined): string | null {
  return value === undefined ? null : value ?? '';
}
