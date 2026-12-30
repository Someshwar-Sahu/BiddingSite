import type Database from 'better-sqlite3';
import type {AuctionType} from './auction-rules.js';

// Scope the release switch to a single connection. Never infer direction from
// the flag or persist it in an auction record.
const saleEnabled = new WeakSet<Database.Database>();

export function configureSale(db: Database.Database, setting: string | undefined) {
  if (setting === 'true') saleEnabled.add(db);
  else {
    saleEnabled.delete(db);
    if (setting !== undefined && setting !== '' && setting !== 'false')
      throw new Error('SALE_AUCTIONS_ENABLED must be true or false.');
  }
}

export function enableSaleForQA(db: Database.Database) {
  if (!db.memory) throw new Error('Sale QA requires an in-memory database.');
  saleEnabled.add(db);
}

export function enabledType(db: Database.Database, value: unknown): value is AuctionType {
  return value === 'reverse' || (value === 'forward' && saleEnabled.has(db));
}

export function compatibleLots(type: AuctionType, lots: unknown) {
  if (!Array.isArray(lots)) return [];
  return lots.map(lot => {
    if (!lot || typeof lot !== 'object') return lot;
    if (('auction_type' in lot && lot.auction_type !== type) ||
        ('bid_decrement' in lot && ('bid_step' in lot || type === 'forward'))) return null;
    const {bid_step, auction_type, ...rest} = lot;
    // Existing editor controls use the original field name until FA5.
    return 'bid_step' in lot ? {...rest, bid_decrement:bid_step} : rest;
  });
}

export function neutralLots(lots: any[]) {
  return lots.map(lot => {
    if (!lot || typeof lot !== 'object') return lot;
    const {bid_decrement,...rest} = lot;
    return {...rest,bid_step:bid_decrement};
  });
}
