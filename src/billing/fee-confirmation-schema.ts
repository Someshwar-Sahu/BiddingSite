import type Database from 'better-sqlite3';

export function migrateFeeConfirmations(db:Database.Database) {
  const version='billing-fee-confirmation-v1';
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    CREATE TABLE billing_fee_confirmation_snapshots (
      organization_id TEXT NOT NULL,
      agreement_revision INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      issuer_revision INTEGER REFERENCES billing_setting_versions(revision),
      PRIMARY KEY (organization_id,agreement_revision),
      FOREIGN KEY (organization_id,agreement_revision) REFERENCES billing_fee_agreements(organization_id,revision)
    ) STRICT;
    CREATE TRIGGER immutable_fee_confirmation_update BEFORE UPDATE ON billing_fee_confirmation_snapshots
      BEGIN SELECT RAISE(ABORT,'Fee confirmation history is immutable'); END;
    CREATE TRIGGER immutable_fee_confirmation_delete BEFORE DELETE ON billing_fee_confirmation_snapshots
      BEGIN SELECT RAISE(ABORT,'Fee confirmation history is immutable'); END;
  `);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
