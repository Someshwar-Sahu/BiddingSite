import type Database from 'better-sqlite3';
import {MAX_PAISE} from './money.js';

export function migrateCancellation(db:Database.Database) {
  const version='billing-cancellation-v1';
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE billing_cancellations (
      auction_id TEXT PRIMARY KEY REFERENCES auctions(id), organization_id TEXT REFERENCES organizations(id),
      obligation_id TEXT, quote_revision INTEGER, actor_id TEXT NOT NULL REFERENCES platform_users(id),
      operation_id TEXT NOT NULL UNIQUE, previous_status TEXT NOT NULL, schedule TEXT NOT NULL,
      cutoff_minutes INTEGER NOT NULL CHECK(cutoff_minutes>=0),
      classification TEXT NOT NULL CHECK(classification IN ('pre_start','customer_fault','operational','platform_failure')),
      reason TEXT NOT NULL, evidence TEXT, eligible INTEGER NOT NULL CHECK(eligible IN (0,1)),
      recorded_at INTEGER NOT NULL,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision),
      CHECK ((obligation_id IS NULL)=(quote_revision IS NULL)),
      CHECK (classification<>'platform_failure' OR coalesce(length(trim(evidence)),0)>0)
    ) STRICT;
    CREATE INDEX billing_cancelled_company ON billing_cancellations(organization_id,recorded_at DESC);
    CREATE TABLE billing_cancellation_vendors (
      auction_id TEXT NOT NULL REFERENCES billing_cancellations(auction_id),
      vendor_id TEXT NOT NULL, PRIMARY KEY(auction_id,vendor_id)
    ) STRICT;
    CREATE TABLE billing_cancellation_mail (
      auction_id TEXT NOT NULL, vendor_id TEXT NOT NULL, next_attempt INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0, claim TEXT, sent_at INTEGER,
      PRIMARY KEY(auction_id,vendor_id),
      FOREIGN KEY(auction_id,vendor_id) REFERENCES billing_cancellation_vendors(auction_id,vendor_id)
    ) STRICT;
    CREATE TABLE billing_auction_passes (
      id TEXT PRIMARY KEY, auction_id TEXT NOT NULL UNIQUE REFERENCES billing_cancellations(auction_id),
      obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      unit_paise INTEGER NOT NULL CHECK(unit_paise BETWEEN 1 AND ${MAX_PAISE}),
      authorized_by TEXT NOT NULL REFERENCES platform_users(id), issued_at INTEGER NOT NULL,
      operation_id TEXT NOT NULL UNIQUE,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE VIEW billing_entitlements AS
      SELECT id,obligation_id,organization_id,quote_revision,origin,quantity,unit_paise,closing_claim,issued_at
      FROM billing_entitlement_issues
      UNION ALL
      SELECT id,obligation_id,organization_id,quote_revision,'cancellation',1,unit_paise,NULL,issued_at
      FROM billing_auction_passes;
    CREATE TABLE billing_entitlement_reservations (
      obligation_id TEXT PRIMARY KEY, issue_id TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal>0),
      organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id), reserved_at INTEGER NOT NULL,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE INDEX billing_entitlement_reservation_range ON billing_entitlement_reservations(issue_id,ordinal);
    INSERT INTO billing_entitlement_reservations(obligation_id,issue_id,ordinal,organization_id,quote_revision,actor_id,reserved_at)
      SELECT obligation_id,issue_id,ordinal,organization_id,quote_revision,actor_id,reserved_at FROM billing_token_reservations;
    CREATE TABLE billing_entitlement_restorations (
      obligation_id TEXT PRIMARY KEY REFERENCES billing_entitlement_reservations(obligation_id),
      auction_id TEXT NOT NULL UNIQUE REFERENCES billing_cancellations(auction_id),
      actor_id TEXT NOT NULL REFERENCES platform_users(id), recorded_at INTEGER NOT NULL
    ) STRICT;
    CREATE VIEW billing_active_reservations AS SELECT r.* FROM billing_entitlement_reservations r
      WHERE NOT EXISTS(SELECT 1 FROM billing_entitlement_restorations x WHERE x.obligation_id=r.obligation_id);
    CREATE TABLE billing_refunds (
      id TEXT PRIMARY KEY, organization_id TEXT NOT NULL, obligation_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      auction_id TEXT REFERENCES billing_cancellations(auction_id), issue_id TEXT, ordinal INTEGER CHECK(ordinal>0),
      requested_by TEXT NOT NULL REFERENCES platform_users(id), requested_at INTEGER NOT NULL, reason TEXT NOT NULL,
      cash_paise INTEGER NOT NULL CHECK(cash_paise BETWEEN 1 AND ${MAX_PAISE}),
      tds_paise INTEGER NOT NULL CHECK(tds_paise BETWEEN 0 AND ${MAX_PAISE}),
      funding_json TEXT NOT NULL CHECK(json_valid(funding_json)),
      CHECK ((auction_id IS NULL)<>(issue_id IS NULL)), CHECK ((issue_id IS NULL)=(ordinal IS NULL)),
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE INDEX billing_refund_company ON billing_refunds(organization_id,requested_at DESC);
    CREATE INDEX billing_refund_funding ON billing_refunds(obligation_id,quote_revision);
    CREATE TABLE billing_refund_events (
      id INTEGER PRIMARY KEY, refund_id TEXT NOT NULL REFERENCES billing_refunds(id),
      status TEXT NOT NULL CHECK(status IN ('requested','approved','rejected','withdrawn','processing','completed')),
      actor_id TEXT NOT NULL REFERENCES platform_users(id), occurred_at INTEGER NOT NULL, reason TEXT NOT NULL,
      operation_id TEXT NOT NULL UNIQUE, operation_digest TEXT NOT NULL,
      transfer_date TEXT, ledger_id TEXT UNIQUE REFERENCES billing_ledger_entries(id),
      CHECK ((status='completed')=(transfer_date IS NOT NULL AND ledger_id IS NOT NULL))
    ) STRICT;
    CREATE INDEX billing_refund_history ON billing_refund_events(refund_id,id DESC);
    CREATE VIEW billing_refund_status AS
      SELECT r.*,e.status,e.occurred_at AS updated_at,e.reason AS decision_reason,e.transfer_date,e.ledger_id
      FROM billing_refunds r JOIN billing_refund_events e ON e.id=(SELECT max(x.id) FROM billing_refund_events x WHERE x.refund_id=r.id);
    CREATE VIEW billing_blocked_entitlements AS
      SELECT issue_id,ordinal,status FROM billing_refund_status
      WHERE issue_id IS NOT NULL AND status NOT IN ('rejected','withdrawn');
    CREATE TRIGGER billing_reservation_integrity BEFORE INSERT ON billing_entitlement_reservations
      WHEN NOT EXISTS(SELECT 1 FROM billing_entitlements e WHERE e.id=NEW.issue_id AND e.organization_id=NEW.organization_id AND NEW.ordinal<=e.quantity)
        OR EXISTS(SELECT 1 FROM billing_active_reservations r WHERE r.issue_id=NEW.issue_id AND r.ordinal=NEW.ordinal)
        OR EXISTS(SELECT 1 FROM billing_blocked_entitlements r WHERE r.issue_id=NEW.issue_id AND r.ordinal=NEW.ordinal)
        OR EXISTS(SELECT 1 FROM billing_entitlement_invalidations i WHERE i.issue_id=NEW.issue_id)
      BEGIN SELECT RAISE(ABORT,'Entitlement is unavailable'); END;
  `);
  for (const table of ['billing_cancellations','billing_auction_passes','billing_entitlement_reservations',
    'billing_entitlement_restorations','billing_refunds','billing_refund_events']) for (const op of ['UPDATE','DELETE'])
    db.exec(`CREATE TRIGGER ${table}_${op.toLowerCase()} BEFORE ${op} ON ${table}
      BEGIN SELECT RAISE(ABORT,'Cancellation and refund history is immutable'); END;`);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
