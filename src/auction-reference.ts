import type Database from 'better-sqlite3';

/** Allocate inside the same immediate transaction that inserts the auction. */
export function allocateAuctionReference(db: Database.Database, organizationName: string): string {
  if (!db.inTransaction) throw new Error('Auction references require an auction transaction.');
  const code = organizationName.trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24) || 'CORP';
  const prefix = `NTA-${code}-`;
  const rows = db.prepare('SELECT reference FROM auction_reference_history WHERE reference LIKE ?')
    .all(`${prefix}%`) as {reference: string}[];
  let highest = 0n;
  for (const {reference} of rows) {
    const suffix = reference.slice(prefix.length);
    if (/^\d+$/.test(suffix)) {
      const sequence = BigInt(suffix);
      if (sequence > highest) highest = sequence;
    }
  }
  return `${prefix}${String(highest + 1n).padStart(2, '0')}`;
}

export function migrateAuctionReferenceHistory(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auction_reference_history (reference TEXT PRIMARY KEY NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_auction_reference_history_lookup ON auction_reference_history(reference COLLATE NOCASE);
    INSERT OR IGNORE INTO auction_reference_history (reference) SELECT id FROM auctions;
    CREATE TRIGGER IF NOT EXISTS remember_auction_reference AFTER INSERT ON auctions
    BEGIN
      INSERT OR IGNORE INTO auction_reference_history (reference) VALUES (NEW.id);
    END;
  `);
}
