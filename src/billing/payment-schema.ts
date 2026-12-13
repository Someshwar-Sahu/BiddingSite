import type Database from 'better-sqlite3';
import {MAX_PAISE} from './money.js';

export function migratePayments(db:Database.Database) {
  const version='billing-payments-v1';
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE billing_finance_links (
      digest TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      bank_version INTEGER NOT NULL REFERENCES billing_setting_versions(revision),
      issued_by TEXT NOT NULL REFERENCES platform_users(id), issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK(expires_at>issued_at),
      revoked_at INTEGER, revoke_reason TEXT,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE UNIQUE INDEX billing_finance_active ON billing_finance_links(obligation_id,quote_revision) WHERE revoked_at IS NULL;
    CREATE TABLE billing_finance_rate (
      scope TEXT NOT NULL, bucket INTEGER NOT NULL, hits INTEGER NOT NULL,
      PRIMARY KEY(scope,bucket)
    ) STRICT;
    CREATE INDEX billing_finance_rate_expiry ON billing_finance_rate(bucket);
    CREATE TABLE billing_payment_claims (
      id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      reference TEXT COLLATE NOCASE NOT NULL, reported_paise INTEGER NOT NULL CHECK(reported_paise BETWEEN 1 AND ${MAX_PAISE}),
      transfer_date TEXT NOT NULL, method TEXT NOT NULL, finance_email TEXT,
      bank_version INTEGER NOT NULL REFERENCES billing_setting_versions(revision),
      submitted_by TEXT REFERENCES platform_users(id), finance_digest TEXT REFERENCES billing_finance_links(digest),
      submitted_at INTEGER NOT NULL, closed_at INTEGER, operation_id TEXT NOT NULL,
      CHECK ((submitted_by IS NULL)!=(finance_digest IS NULL)),
      UNIQUE(obligation_id,quote_revision,operation_id),
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE UNIQUE INDEX billing_claim_pending_quote ON billing_payment_claims(obligation_id,quote_revision) WHERE closed_at IS NULL;
    CREATE UNIQUE INDEX billing_claim_pending_ref ON billing_payment_claims(reference) WHERE closed_at IS NULL;
    CREATE INDEX billing_claim_history ON billing_payment_claims(obligation_id,quote_revision,submitted_at DESC);
    CREATE TABLE billing_payment_decisions (
      claim_id TEXT PRIMARY KEY REFERENCES billing_payment_claims(id), status TEXT NOT NULL CHECK(status IN ('verified','rejected')),
      actor_id TEXT NOT NULL REFERENCES platform_users(id), decided_at INTEGER NOT NULL, reason TEXT NOT NULL,
      verified_date TEXT, bank_version INTEGER REFERENCES billing_setting_versions(revision),
      receipt_number TEXT UNIQUE, cash_entry TEXT UNIQUE REFERENCES billing_ledger_entries(id),
      tds_entry TEXT UNIQUE REFERENCES billing_ledger_entries(id), tds_evidence TEXT,
      cash_applied INTEGER NOT NULL CHECK(cash_applied>=0), tds_applied INTEGER NOT NULL CHECK(tds_applied>=0),
      excess INTEGER NOT NULL CHECK(excess>=0), remaining INTEGER NOT NULL CHECK(remaining>=0),
      operation_id TEXT NOT NULL UNIQUE, operation_digest TEXT NOT NULL,
      CHECK ((status='verified')=(receipt_number IS NOT NULL AND cash_entry IS NOT NULL))
    ) STRICT;
    CREATE TABLE billing_payment_reversals (
      claim_id TEXT PRIMARY KEY REFERENCES billing_payment_decisions(claim_id), actor_id TEXT NOT NULL REFERENCES platform_users(id),
      reversed_at INTEGER NOT NULL, reason TEXT NOT NULL, resulting_outstanding INTEGER NOT NULL CHECK(resulting_outstanding>=0)
    ) STRICT;
    CREATE TABLE billing_unallocated_credits (
      id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      reference TEXT COLLATE NOCASE NOT NULL UNIQUE, amount_paise INTEGER NOT NULL CHECK(amount_paise BETWEEN 1 AND ${MAX_PAISE}),
      bank_version INTEGER NOT NULL REFERENCES billing_setting_versions(revision), transfer_date TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id), recorded_at INTEGER NOT NULL, resolution TEXT NOT NULL,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE TABLE billing_payment_flags (
      claim_id TEXT PRIMARY KEY REFERENCES billing_payment_claims(id), actor_id TEXT NOT NULL REFERENCES platform_users(id),
      reported_at INTEGER NOT NULL, reason TEXT NOT NULL
    ) STRICT;
    CREATE TABLE billing_entitlement_issues (
      id TEXT PRIMARY KEY, obligation_id TEXT NOT NULL, organization_id TEXT NOT NULL, quote_revision INTEGER NOT NULL,
      origin TEXT NOT NULL CHECK(origin='purchase'), quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND ${MAX_PAISE}),
      unit_paise INTEGER NOT NULL CHECK(unit_paise BETWEEN 1 AND ${MAX_PAISE}),
      closing_claim TEXT NOT NULL UNIQUE REFERENCES billing_payment_decisions(claim_id), issued_at INTEGER NOT NULL,
      FOREIGN KEY(obligation_id,organization_id,quote_revision)
        REFERENCES billing_quote_acceptances(obligation_id,organization_id,quote_revision)
    ) STRICT;
    CREATE INDEX billing_entitlement_company ON billing_entitlement_issues(organization_id,issued_at DESC);
    CREATE TABLE billing_entitlement_funding (
      issue_id TEXT NOT NULL REFERENCES billing_entitlement_issues(id), claim_id TEXT NOT NULL REFERENCES billing_payment_decisions(claim_id),
      start_paise INTEGER NOT NULL CHECK(start_paise>=0), cash_paise INTEGER NOT NULL CHECK(cash_paise>=0),
      tds_paise INTEGER NOT NULL CHECK(tds_paise>=0), PRIMARY KEY(issue_id,claim_id)
    ) STRICT;
    CREATE TABLE billing_entitlement_invalidations (
      issue_id TEXT PRIMARY KEY REFERENCES billing_entitlement_issues(id),
      reversal_claim TEXT NOT NULL REFERENCES billing_payment_reversals(claim_id)
    ) STRICT;
  `);
  for (const table of ['billing_payment_decisions','billing_payment_reversals','billing_unallocated_credits','billing_payment_flags','billing_entitlement_issues',
    'billing_entitlement_funding','billing_entitlement_invalidations']) {
    for (const op of ['UPDATE','DELETE']) db.exec(`CREATE TRIGGER ${table}_${op.toLowerCase()} BEFORE ${op} ON ${table}
      BEGIN SELECT RAISE(ABORT,'Payment history is immutable'); END;`);
  }
  db.exec(`
    CREATE TRIGGER billing_cash_unallocated_reference BEFORE INSERT ON billing_ledger_entries
    WHEN NEW.kind='cash_received' AND EXISTS (SELECT 1 FROM billing_unallocated_credits WHERE reference=NEW.bank_reference)
    BEGIN SELECT RAISE(ABORT,'Bank transaction already recorded'); END;
    CREATE TRIGGER billing_unallocated_cash_reference BEFORE INSERT ON billing_unallocated_credits
    WHEN EXISTS (SELECT 1 FROM billing_ledger_entries WHERE kind='cash_received' AND bank_reference=NEW.reference)
    BEGIN SELECT RAISE(ABORT,'Bank transaction already recorded'); END;
    CREATE TRIGGER billing_payment_claim_frozen BEFORE UPDATE ON billing_payment_claims
    WHEN OLD.closed_at IS NOT NULL OR NEW.closed_at IS NULL OR NEW.id IS NOT OLD.id
      OR NEW.obligation_id IS NOT OLD.obligation_id OR NEW.organization_id IS NOT OLD.organization_id
      OR NEW.quote_revision IS NOT OLD.quote_revision OR NEW.reference IS NOT OLD.reference
      OR NEW.reported_paise IS NOT OLD.reported_paise OR NEW.transfer_date IS NOT OLD.transfer_date
      OR NEW.method IS NOT OLD.method OR NEW.finance_email IS NOT OLD.finance_email OR NEW.bank_version IS NOT OLD.bank_version
      OR NEW.submitted_by IS NOT OLD.submitted_by OR NEW.finance_digest IS NOT OLD.finance_digest
      OR NEW.submitted_at IS NOT OLD.submitted_at OR NEW.operation_id IS NOT OLD.operation_id
    BEGIN SELECT RAISE(ABORT,'Payment submission is immutable'); END;
    CREATE TRIGGER billing_payment_claim_delete BEFORE DELETE ON billing_payment_claims
    BEGIN SELECT RAISE(ABORT,'Payment submission is immutable'); END;
  `);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
