import type Database from 'better-sqlite3';
import { MAX_PAISE } from './money.js';

const version = 'billing-foundation-v1';
const utcNow = "(strftime('%Y-%m-%dT%H:%M:%fZ','now'))";

/** Called inside the startup write transaction with foreign keys enabled. */
export function migrateBillingFoundation(db: Database.Database): void {
  if (!db.inTransaction || db.pragma('foreign_keys', { simple: true }) !== 1 ||
      db.pragma('recursive_triggers', { simple: true }) !== 1) {
    throw new Error('Billing schema upgrades require a transaction with foreign keys and recursive triggers enabled.');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS billing_schema_migrations (
    version TEXT PRIMARY KEY NOT NULL,
    applied_at TEXT NOT NULL DEFAULT ${utcNow}
  ) STRICT`);
  if (db.prepare('SELECT version FROM billing_schema_migrations WHERE version = ?').get(version)) return;

  db.exec(`
    CREATE UNIQUE INDEX billing_tender_org_key ON tender_requests (id, customer_org_id);
    CREATE UNIQUE INDEX billing_auction_org_key ON auctions (id, customer_org_id);
    CREATE UNIQUE INDEX billing_user_org_key ON platform_users (id, organization_id);

    CREATE TABLE billing_policy_defaults (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      proposed_fee_paise INTEGER CHECK (proposed_fee_paise BETWEEN 1 AND ${MAX_PAISE}),
      unpaid_auction_limit INTEGER NOT NULL DEFAULT 0 CHECK (unpaid_auction_limit BETWEEN 0 AND ${MAX_PAISE}),
      pay_later_days INTEGER CHECK (pay_later_days BETWEEN 0 AND ${MAX_PAISE}),
      cancellation_cutoff_minutes INTEGER NOT NULL DEFAULT 60 CHECK (cancellation_cutoff_minutes BETWEEN 0 AND ${MAX_PAISE}),
      verification_grace_minutes INTEGER NOT NULL DEFAULT 1440 CHECK (verification_grace_minutes BETWEEN 0 AND ${MAX_PAISE})
    ) STRICT;

    CREATE TABLE billing_company_policies (
      organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organizations(id),
      unpaid_auction_limit INTEGER CHECK (unpaid_auction_limit BETWEEN 0 AND ${MAX_PAISE}),
      pay_later_days INTEGER CHECK (pay_later_days BETWEEN 0 AND ${MAX_PAISE}),
      cancellation_cutoff_minutes INTEGER CHECK (cancellation_cutoff_minutes BETWEEN 0 AND ${MAX_PAISE}),
      verification_grace_minutes INTEGER CHECK (verification_grace_minutes BETWEEN 0 AND ${MAX_PAISE})
    ) STRICT;

    CREATE TABLE billing_fee_agreements (
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND ${MAX_PAISE}),
      fee_paise INTEGER NOT NULL CHECK (fee_paise BETWEEN 1 AND ${MAX_PAISE}),
      accepted_by TEXT NOT NULL,
      accepted_at TEXT NOT NULL,
      effective_at TEXT NOT NULL,
      terms_version TEXT NOT NULL CHECK (length(trim(terms_version)) > 0),
      PRIMARY KEY (organization_id, revision),
      UNIQUE (organization_id, revision, fee_paise),
      FOREIGN KEY (accepted_by, organization_id) REFERENCES platform_users(id, organization_id)
    ) STRICT;

    CREATE TABLE billing_obligations (
      id TEXT PRIMARY KEY NOT NULL,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      tender_id TEXT UNIQUE,
      auction_id TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT ${utcNow},
      UNIQUE (id, organization_id),
      FOREIGN KEY (tender_id, organization_id) REFERENCES tender_requests(id, customer_org_id),
      FOREIGN KEY (auction_id, organization_id) REFERENCES auctions(id, customer_org_id)
    ) STRICT;
    CREATE INDEX billing_obligations_company ON billing_obligations(organization_id, created_at, id);

    CREATE TABLE billing_quote_versions (
      obligation_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND ${MAX_PAISE}),
      fee_paise INTEGER NOT NULL CHECK (fee_paise BETWEEN 1 AND ${MAX_PAISE}),
      fee_agreement_revision INTEGER,
      created_by TEXT NOT NULL REFERENCES platform_users(id),
      created_at TEXT NOT NULL DEFAULT ${utcNow},
      PRIMARY KEY (obligation_id, revision),
      UNIQUE (obligation_id, organization_id, revision),
      FOREIGN KEY (obligation_id, organization_id) REFERENCES billing_obligations(id, organization_id),
      FOREIGN KEY (organization_id, fee_agreement_revision, fee_paise)
        REFERENCES billing_fee_agreements(organization_id, revision, fee_paise)
    ) STRICT;

    CREATE TABLE billing_quote_acceptances (
      obligation_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      quote_revision INTEGER NOT NULL,
      accepted_by TEXT NOT NULL,
      accepted_at TEXT NOT NULL,
      terms_version TEXT NOT NULL CHECK (length(trim(terms_version)) > 0),
      cancellation_cutoff_minutes INTEGER NOT NULL CHECK (cancellation_cutoff_minutes BETWEEN 0 AND ${MAX_PAISE}),
      PRIMARY KEY (obligation_id, quote_revision),
      UNIQUE (obligation_id, organization_id, quote_revision),
      FOREIGN KEY (obligation_id, organization_id, quote_revision)
        REFERENCES billing_quote_versions(obligation_id, organization_id, revision),
      FOREIGN KEY (accepted_by, organization_id) REFERENCES platform_users(id, organization_id)
    ) STRICT;

    CREATE TABLE billing_ledger_entries (
      id TEXT PRIMARY KEY NOT NULL,
      obligation_id TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      quote_revision INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('cash_received','tds_verified','refund_paid','excess_returned','reversal')),
      amount_paise INTEGER NOT NULL CHECK (amount_paise BETWEEN 1 AND ${MAX_PAISE}),
      bank_reference TEXT COLLATE NOCASE,
      reverses_id TEXT UNIQUE,
      recorded_by TEXT NOT NULL REFERENCES platform_users(id),
      recorded_at TEXT NOT NULL DEFAULT ${utcNow},
      UNIQUE (id, obligation_id, organization_id, quote_revision),
      FOREIGN KEY (obligation_id, organization_id, quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id, organization_id, quote_revision),
      FOREIGN KEY (reverses_id, obligation_id, organization_id, quote_revision)
        REFERENCES billing_ledger_entries(id, obligation_id, organization_id, quote_revision),
      CHECK ((kind = 'reversal') = (reverses_id IS NOT NULL)),
      CHECK ((kind IN ('cash_received','refund_paid','excess_returned')) = (bank_reference IS NOT NULL)),
      CHECK (bank_reference IS NULL OR (bank_reference = trim(bank_reference) AND length(bank_reference) BETWEEN 1 AND 128))
    ) STRICT;
    CREATE INDEX billing_ledger_quote ON billing_ledger_entries(obligation_id, quote_revision, recorded_at);
    CREATE UNIQUE INDEX billing_ledger_inbound_reference ON billing_ledger_entries(bank_reference)
      WHERE kind = 'cash_received';
    CREATE UNIQUE INDEX billing_ledger_outbound_reference ON billing_ledger_entries(bank_reference)
      WHERE kind IN ('refund_paid','excess_returned');
    CREATE TRIGGER billing_ledger_reversal_check BEFORE INSERT ON billing_ledger_entries
    WHEN NEW.kind = 'reversal' AND NOT EXISTS (
      SELECT 1 FROM billing_ledger_entries original
      WHERE original.id = NEW.reverses_id AND original.kind IN ('cash_received','tds_verified')
        AND original.amount_paise = NEW.amount_paise
    ) BEGIN
      SELECT RAISE(ABORT, 'Reversal must match an original cash receipt or withholding entry.');
    END;

    CREATE TABLE billing_audit_events (
      id INTEGER PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      obligation_id TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      action TEXT NOT NULL CHECK (length(trim(action)) > 0),
      previous_state TEXT,
      resulting_state TEXT NOT NULL,
      reason TEXT,
      previous_revision INTEGER,
      resulting_revision INTEGER NOT NULL,
      operation_id TEXT NOT NULL COLLATE NOCASE,
      operation_digest TEXT NOT NULL CHECK (length(operation_digest) = 64),
      recorded_at TEXT NOT NULL DEFAULT ${utcNow},
      UNIQUE (organization_id, operation_id),
      FOREIGN KEY (obligation_id, organization_id, previous_revision)
        REFERENCES billing_quote_versions(obligation_id, organization_id, revision),
      FOREIGN KEY (obligation_id, organization_id, resulting_revision)
        REFERENCES billing_quote_versions(obligation_id, organization_id, revision)
    ) STRICT;
    CREATE INDEX billing_audit_company ON billing_audit_events(organization_id, recorded_at, id);

    CREATE TRIGGER billing_obligation_identity BEFORE UPDATE ON billing_obligations
    WHEN NEW.id IS NOT OLD.id OR NEW.organization_id IS NOT OLD.organization_id OR NEW.created_at IS NOT OLD.created_at
      OR (OLD.tender_id IS NOT NULL AND NEW.tender_id IS NOT OLD.tender_id)
      OR (OLD.auction_id IS NOT NULL AND NEW.auction_id IS NOT OLD.auction_id)
    BEGIN SELECT RAISE(ABORT, 'Billing obligation identity cannot change.'); END;
    CREATE TRIGGER billing_obligation_prevent_delete BEFORE DELETE ON billing_obligations
    BEGIN SELECT RAISE(ABORT, 'Billing obligations cannot be deleted.'); END;
  `);

  for (const table of ['billing_fee_agreements', 'billing_quote_versions', 'billing_quote_acceptances', 'billing_ledger_entries', 'billing_audit_events']) {
    for (const operation of ['UPDATE', 'DELETE']) {
      db.exec(`CREATE TRIGGER ${table}_prevent_${operation.toLowerCase()} BEFORE ${operation} ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Billing history is append-only.'); END;`);
    }
  }
  db.prepare('INSERT INTO billing_schema_migrations (version) VALUES (?)').run(version);
}
