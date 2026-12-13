import type Database from 'better-sqlite3';

export function migrateFinancialAuthorization(db:Database.Database) {
  const version='billing-authorization-v1';
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE billing_credit_snapshots (
      obligation_id TEXT NOT NULL, quote_revision INTEGER NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>=0),
      due_at INTEGER, grace_minutes INTEGER NOT NULL CHECK(grace_minutes>=0), PRIMARY KEY(obligation_id,quote_revision),
      FOREIGN KEY(obligation_id,quote_revision) REFERENCES billing_quote_acceptances(obligation_id,quote_revision)
    ) STRICT;
    CREATE TABLE billing_credit_requests (
      id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id), requested_at INTEGER NOT NULL, reason TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK(capacity>0), due_at INTEGER NOT NULL CHECK(due_at>requested_at),
      grace_minutes INTEGER NOT NULL CHECK(grace_minutes>=0),
      FOREIGN KEY(obligation_id,organization_id,quote_revision) REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE INDEX billing_credit_company ON billing_credit_requests(organization_id,requested_at DESC);
    CREATE INDEX billing_credit_quote ON billing_credit_requests(obligation_id,quote_revision);
    CREATE TABLE billing_credit_decisions (
      request_id TEXT PRIMARY KEY REFERENCES billing_credit_requests(id), actor_id TEXT NOT NULL REFERENCES platform_users(id),
      status TEXT NOT NULL CHECK(status IN ('approved','rejected','withdrawn')), decided_at INTEGER NOT NULL, reason TEXT NOT NULL,
      operation_id TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE billing_credit_extensions (
      id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES billing_credit_decisions(request_id),
      actor_id TEXT NOT NULL REFERENCES platform_users(id), prior_due INTEGER NOT NULL, new_due INTEGER NOT NULL CHECK(new_due>prior_due),
      reason TEXT NOT NULL, recorded_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE billing_token_reservations (
      issue_id TEXT NOT NULL REFERENCES billing_entitlement_issues(id), ordinal INTEGER NOT NULL CHECK(ordinal>0),
      obligation_id TEXT NOT NULL UNIQUE, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id), reserved_at INTEGER NOT NULL,
      PRIMARY KEY(issue_id,ordinal),
      FOREIGN KEY(obligation_id,organization_id,quote_revision) REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE TABLE billing_auction_launches (
      auction_id TEXT PRIMARY KEY REFERENCES auctions(id), obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL,
      quote_revision INTEGER NOT NULL, mechanism TEXT NOT NULL CHECK(mechanism IN ('cash','credit','token')),
      source_id TEXT NOT NULL, actor_id TEXT REFERENCES platform_users(id), started_at INTEGER NOT NULL, reason TEXT,
      FOREIGN KEY(obligation_id,organization_id,quote_revision) REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE TABLE billing_auction_holds (
      auction_id TEXT PRIMARY KEY REFERENCES auctions(id), schedule TEXT NOT NULL, reason TEXT NOT NULL, recorded_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE billing_financial_vendor_assignments (
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE, vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      PRIMARY KEY(auction_id,vendor_id)
    ) STRICT;
    CREATE TABLE billing_vendor_delivery (
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      event TEXT NOT NULL CHECK(event IN ('invitation','postponed')), schedule TEXT NOT NULL,
      next_attempt INTEGER NOT NULL, attempt INTEGER NOT NULL DEFAULT 0, sent_at INTEGER, claim TEXT,
      PRIMARY KEY(auction_id,vendor_id,event,schedule)
    ) STRICT;
    CREATE TABLE billing_financial_notices (
      event_key TEXT PRIMARY KEY, created_at INTEGER NOT NULL
    ) STRICT;
  `);
  for (const table of ['billing_credit_snapshots','billing_credit_requests','billing_credit_decisions','billing_credit_extensions',
    'billing_token_reservations','billing_auction_launches']) for (const operation of ['UPDATE','DELETE']) db.exec(
    `CREATE TRIGGER ${table}_immutable_${operation} BEFORE ${operation} ON ${table}
      BEGIN SELECT RAISE(ABORT,'Financial authorization evidence is immutable'); END;`);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
