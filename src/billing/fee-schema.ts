import type Database from 'better-sqlite3';
import { MAX_PAISE } from './money.js';

const version = 'billing-fees-v1';

export function migrateBillingFees(db: Database.Database) {
  if (!db.inTransaction) throw new Error('Fee migration requires a transaction.');
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE billing_fee_terms (
      version TEXT PRIMARY KEY NOT NULL,
      content TEXT NOT NULL
    ) STRICT;
    CREATE TABLE billing_fee_cycles (
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      started_at INTEGER NOT NULL,
      agreement_revision INTEGER NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('acceptance','automatic','resolution')),
      PRIMARY KEY (organization_id,started_at),
      FOREIGN KEY (organization_id,agreement_revision) REFERENCES billing_fee_agreements(organization_id,revision)
    ) STRICT;
    CREATE TABLE billing_fee_offers (
      id INTEGER PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      cycle_started_at INTEGER,
      previous_id INTEGER,
      party TEXT NOT NULL CHECK(party IN ('admin','customer')),
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      fee_paise INTEGER NOT NULL CHECK(fee_paise BETWEEN 1 AND ${MAX_PAISE}),
      reason TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      deadline INTEGER NOT NULL CHECK(deadline>created_at),
      terms_version TEXT NOT NULL REFERENCES billing_fee_terms(version),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','superseded','accepted','rejected','expired')),
      UNIQUE(organization_id,id),
      FOREIGN KEY(organization_id,previous_id) REFERENCES billing_fee_offers(organization_id,id),
      FOREIGN KEY(organization_id,cycle_started_at) REFERENCES billing_fee_cycles(organization_id,started_at)
    ) STRICT;
    CREATE UNIQUE INDEX billing_fee_pending ON billing_fee_offers(organization_id) WHERE status='pending';
    CREATE INDEX billing_fee_company_history ON billing_fee_offers(organization_id,id DESC);
    CREATE TABLE billing_fee_events (
      id INTEGER PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      action TEXT NOT NULL,
      actor_id TEXT REFERENCES platform_users(id),
      offer_id INTEGER,
      agreement_revision INTEGER,
      recorded_at INTEGER NOT NULL,
      reason TEXT NOT NULL,
      operation_id TEXT UNIQUE,
      request TEXT,
      FOREIGN KEY(organization_id,offer_id) REFERENCES billing_fee_offers(organization_id,id),
      FOREIGN KEY(organization_id,agreement_revision) REFERENCES billing_fee_agreements(organization_id,revision)
    ) STRICT;
    CREATE INDEX billing_fee_event_history ON billing_fee_events(organization_id,id DESC);
  `);
  for (const table of ['billing_fee_terms','billing_fee_cycles','billing_fee_events']) {
    db.exec(`CREATE TRIGGER ${table}_immutable_update BEFORE UPDATE ON ${table} BEGIN
      SELECT RAISE(ABORT,'Immutable fee history'); END;
      CREATE TRIGGER ${table}_immutable_delete BEFORE DELETE ON ${table} BEGIN
      SELECT RAISE(ABORT,'Immutable fee history'); END;`);
  }
  db.exec(`CREATE TRIGGER billing_fee_offer_update BEFORE UPDATE ON billing_fee_offers WHEN
    OLD.status<>'pending' OR NEW.status='pending' OR
    OLD.id IS NOT NEW.id OR OLD.organization_id IS NOT NEW.organization_id OR
    OLD.cycle_started_at IS NOT NEW.cycle_started_at OR OLD.previous_id IS NOT NEW.previous_id OR
    OLD.party IS NOT NEW.party OR OLD.actor_id IS NOT NEW.actor_id OR OLD.fee_paise IS NOT NEW.fee_paise OR
    OLD.reason IS NOT NEW.reason OR OLD.created_at IS NOT NEW.created_at OR
    OLD.deadline IS NOT NEW.deadline OR OLD.terms_version IS NOT NEW.terms_version
    BEGIN SELECT RAISE(ABORT,'Immutable fee offer'); END;
    CREATE TRIGGER billing_fee_offer_delete BEFORE DELETE ON billing_fee_offers BEGIN
      SELECT RAISE(ABORT,'Immutable fee offer'); END;`);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
