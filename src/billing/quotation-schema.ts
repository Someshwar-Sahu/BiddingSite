import type Database from 'better-sqlite3';

export function migrateQuotations(db: Database.Database) {
  if (!db.inTransaction) throw new Error('Quotation migration requires the startup transaction.');
  const version='billing-quotations-v1';
  if (!db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) {
  db.exec(`
    CREATE TABLE billing_quotation_references (
      number INTEGER PRIMARY KEY,
      obligation_id TEXT NOT NULL UNIQUE REFERENCES billing_obligations(id),
      reference TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TABLE billing_quotation_documents (
      obligation_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      organization_id TEXT NOT NULL,
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
      logo_digest TEXT REFERENCES billing_logo_assets(digest),
      PRIMARY KEY(obligation_id,revision),
      FOREIGN KEY(obligation_id,organization_id,revision) REFERENCES billing_quote_versions(obligation_id,organization_id,revision)
    ) STRICT;
    CREATE TABLE billing_quotation_issues (
      obligation_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      issued_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL CHECK(expires_at>issued_at),
      PRIMARY KEY(obligation_id,revision),
      FOREIGN KEY(obligation_id,revision) REFERENCES billing_quotation_documents(obligation_id,revision)
    ) STRICT;
    CREATE TABLE billing_quotation_banks (
      obligation_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      bank_version INTEGER NOT NULL REFERENCES billing_setting_versions(revision),
      PRIMARY KEY(obligation_id,revision),
      FOREIGN KEY(obligation_id,revision) REFERENCES billing_quote_acceptances(obligation_id,quote_revision)
    ) STRICT;
  `);
  for (const table of ['billing_quotation_references','billing_quotation_documents','billing_quotation_issues','billing_quotation_banks']) {
    for (const action of ['UPDATE','DELETE']) db.exec(`CREATE TRIGGER ${table}_immutable_${action.toLowerCase()}
      BEFORE ${action} ON ${table} BEGIN SELECT RAISE(ABORT,'Quotation history is immutable'); END;`);
  }
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
  }
  const purchases='billing-quotations-v2';
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(purchases)) return;
  db.exec(`
    CREATE TABLE billing_token_purchase_quotes (
      obligation_id TEXT PRIMARY KEY NOT NULL REFERENCES billing_obligations(id),
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 9007199254740991)
    ) STRICT;
    CREATE TRIGGER billing_token_purchase_quotes_immutable_update
      BEFORE UPDATE ON billing_token_purchase_quotes BEGIN SELECT RAISE(ABORT,'Token purchase quantity is immutable'); END;
    CREATE TRIGGER billing_token_purchase_quotes_immutable_delete
      BEFORE DELETE ON billing_token_purchase_quotes BEGIN SELECT RAISE(ABORT,'Token purchase quantity is immutable'); END;
    CREATE TABLE billing_quotation_creation_requests (
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      kind TEXT NOT NULL CHECK(kind IN ('tender','auction','token')),
      operation_id TEXT NOT NULL,
      request_digest TEXT NOT NULL,
      result_id TEXT NOT NULL,
      PRIMARY KEY(actor_id,kind,operation_id)
    ) STRICT;
    CREATE TABLE billing_tender_intake_archive (
      tender_id TEXT PRIMARY KEY NOT NULL REFERENCES tender_requests(id),
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
  `);
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(purchases);
}
