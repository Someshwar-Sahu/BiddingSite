import type Database from 'better-sqlite3';

const version = 'auction-direction-v1';
const renames = [
  ['bid_decrement', 'bid_step'],
  ['current_lowest_bid', 'current_best_bid'],
  ['current_l1_vendor_id', 'current_leading_bidder_id'],
] as const;

// Called at the end of initializeDatabase's BEGIN IMMEDIATE. A fresh install
// goes through exactly the same DDL as a pre-direction database.
export function migrateAuctionStorage(db: Database.Database) {
  if (!db.inTransaction) throw new Error('Auction migration requires a transaction');
  db.exec(`CREATE TABLE IF NOT EXISTS auction_schema_migrations (
    version TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const versions = db.prepare('SELECT version FROM auction_schema_migrations').pluck().all();
  if (versions.some(v => v !== version)) throw new Error('Unsupported auction storage version');
  const migrated = versions.includes(version);
  const columns = (table: string) => new Set(
    (db.pragma('table_xinfo(' + table + ')') as {name:string}[]).map(c => c.name));
  const lots = columns('lots');
  const parents = ['auctions','tender_requests'];
  if (parents.some(t => columns(t).has('auction_type') !== migrated) ||
      renames.some(([old, next]) => lots.has(old) === migrated || lots.has(next) !== migrated))
    throw new Error('Unexpected or partially migrated auction schema');

  if (!migrated) {
    for (const [old, next] of renames)
      db.exec(`ALTER TABLE lots RENAME COLUMN ${old} TO ${next}`);
    for (const table of parents) {
      // SQLite requires a non-null default to add a required column to populated
      // tables. Only pre-existing rows may use this temporary marker. The
      // triggers below reject omissions on all subsequent writes.
      db.exec(`ALTER TABLE ${table} ADD COLUMN auction_type TEXT NOT NULL DEFAULT ''
        CHECK(auction_type IN ('','reverse','forward'));
        UPDATE ${table} SET auction_type='reverse' WHERE auction_type='';`);
    }
  }

  for (const action of ['INSERT','UPDATE']) {
    for (const table of parents) {
      db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_type_${action}
        BEFORE ${action} ON ${table}
        WHEN NEW.auction_type IS NULL OR NEW.auction_type NOT IN ('reverse','forward')
        BEGIN SELECT RAISE(ABORT,'Explicit auction type required'); END;`);
    }
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS tender_conversion_type_${action}
      BEFORE ${action} ON tender_requests
      WHEN NEW.converted_auction_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM auctions WHERE id=NEW.converted_auction_id AND auction_type=NEW.auction_type)
      BEGIN SELECT RAISE(ABORT,'Tender and auction types differ'); END;

      CREATE TRIGGER IF NOT EXISTS repeat_type_${action}
      BEFORE ${action} ON auction_repeats
      WHEN NOT EXISTS (SELECT 1 FROM auctions a JOIN auctions s ON a.auction_type=s.auction_type
        WHERE a.id=NEW.auction_id AND s.id=NEW.source_id)
      BEGIN SELECT RAISE(ABORT,'Repeat and source types differ'); END;`);
  }
  db.exec(`
    CREATE TRIGGER IF NOT EXISTS auction_type_replace_guard BEFORE INSERT ON auctions
      WHEN EXISTS (SELECT 1 FROM auctions WHERE id=NEW.id AND auction_type IS NOT NEW.auction_type)
      BEGIN SELECT RAISE(ABORT,'Published auction type is locked'); END;
    CREATE TRIGGER IF NOT EXISTS auction_type_locked BEFORE UPDATE OF auction_type ON auctions
      WHEN OLD.auction_type IS NOT NEW.auction_type
      BEGIN SELECT RAISE(ABORT,'Published auction type is locked'); END;
    CREATE TRIGGER IF NOT EXISTS converted_type_locked BEFORE UPDATE OF auction_type ON tender_requests
      WHEN OLD.converted_auction_id IS NOT NULL AND OLD.auction_type IS NOT NEW.auction_type
      BEGIN SELECT RAISE(ABORT,'Converted tender type is locked'); END;

    -- Explicit projection prevents neutral leader fields leaking through legacy
    -- bidder serializers that remove only current_l1_vendor_id/current_lowest_bid.
    CREATE VIEW IF NOT EXISTS editor_lots AS
      SELECT l.id,l.auction_id,l.lot_number,l.product_name,l.category,l.quantity,l.uom,
        l.start_price,l.reserve_price,l.bid_step AS bid_decrement,l.specifications,
        l.current_best_bid AS current_lowest_bid,l.current_leading_bidder_id AS current_l1_vendor_id,
        l.status,l.created_at
      FROM lots l;
    CREATE VIEW IF NOT EXISTS purchase_lots AS
      SELECT l.id,l.auction_id,l.lot_number,l.product_name,l.category,l.quantity,l.uom,
        l.start_price,l.reserve_price,l.bid_step AS bid_decrement,l.specifications,
        l.current_best_bid AS current_lowest_bid,l.current_leading_bidder_id AS current_l1_vendor_id,
        l.status,l.created_at
      FROM lots l JOIN auctions a ON a.id=l.auction_id WHERE a.auction_type='reverse';
  `);

  if (db.prepare(`SELECT 1 FROM auctions WHERE auction_type NOT IN ('reverse','forward')
    UNION ALL SELECT 1 FROM tender_requests t LEFT JOIN auctions a ON a.id=t.converted_auction_id
      WHERE t.auction_type NOT IN ('reverse','forward') OR
        (t.converted_auction_id IS NOT NULL AND t.auction_type IS NOT a.auction_type)
    UNION ALL SELECT 1 FROM auction_repeats r JOIN auctions a ON a.id=r.auction_id
      JOIN auctions s ON s.id=r.source_id WHERE a.auction_type<>s.auction_type LIMIT 1`).get())
    throw new Error('Inconsistent auction types');
  if (!migrated) {
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Auction migration found invalid references');
    db.prepare('INSERT INTO auction_schema_migrations(version) VALUES (?)').run(version);
  }
}
