/** Shared lot constraints. Tender drafts may omit start/decrement; conversion uses these defaults. */
export function validAuctionLot(lot: any, tender = false): boolean {
  if (!lot || typeof lot.product_name !== 'string' || !lot.product_name.trim()) return false;
  const positive = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) && Number(v) > 0;
  const start = tender && (lot.start_price == null || lot.start_price === '') ? lot.reserve_price : lot.start_price;
  const decrement = tender && (lot.bid_decrement == null || lot.bid_decrement === '') ? 5 : lot.bid_decrement;
  return positive(lot.quantity) && positive(lot.reserve_price) && positive(start) && positive(decrement) && Number(start) >= Number(lot.reserve_price);
}
export function validAuctionLots(lots: unknown, tender = false): boolean {
  return Array.isArray(lots) && lots.length > 0 && lots.every(lot => validAuctionLot(lot, tender));
}
export function isTerminalAuction(status: string): boolean { return status === 'ended' || status === 'cancelled'; }

/** For COALESCE updates, SQL NULL preserves an omitted field. JSON null explicitly clears text. */
export function optionalTextUpdate(value: string | null | undefined): string | null {
  return value === undefined ? null : value ?? '';
}
