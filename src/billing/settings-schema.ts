import type Database from 'better-sqlite3';

const version = 'billing-settings-v1';

export function migrateBillingSettings(db: Database.Database): void {
  if (!db.inTransaction) throw new Error('Billing settings migration requires a transaction.');
  if (db.prepare('SELECT 1 FROM billing_schema_migrations WHERE version=?').get(version)) return;
  db.exec(`
    ALTER TABLE billing_policy_defaults ADD COLUMN quotation_validity_days INTEGER NOT NULL DEFAULT 30 CHECK (quotation_validity_days > 0);
    ALTER TABLE billing_policy_defaults ADD COLUMN reminder_days_json TEXT NOT NULL DEFAULT '[3,1]' CHECK (json_valid(reminder_days_json));
    INSERT OR IGNORE INTO billing_policy_defaults(singleton) VALUES (1);
    ALTER TABLE notifications ADD COLUMN billing_type TEXT CHECK (billing_type IN ('billing_contact_changed','billing_policy_changed'));

    CREATE TABLE billing_logo_assets (
      digest TEXT PRIMARY KEY NOT NULL CHECK (length(digest)=64),
      png BLOB NOT NULL CHECK (length(png) BETWEEN 1 AND 262144)
    ) STRICT;
    CREATE TABLE billing_setting_versions (
      revision INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('business','bank','policy','company-profile','company-policy','contacts')),
      organization_id TEXT REFERENCES organizations(id),
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      recorded_at TEXT NOT NULL,
      reason TEXT NOT NULL,
      document TEXT NOT NULL CHECK (json_valid(document)),
      logo_digest TEXT REFERENCES billing_logo_assets(digest),
      CHECK ((kind IN ('company-profile','company-policy','contacts'))=(organization_id IS NOT NULL)),
      CHECK (kind='business' OR logo_digest IS NULL)
    ) STRICT;
    CREATE INDEX billing_setting_lookup ON billing_setting_versions(kind,organization_id,revision DESC);
    CREATE TABLE billing_contact_memberships (
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      user_id TEXT NOT NULL,
      designation_revision INTEGER NOT NULL REFERENCES billing_setting_versions(revision),
      PRIMARY KEY (organization_id,user_id),
      FOREIGN KEY (user_id,organization_id) REFERENCES platform_users(id,organization_id)
    ) STRICT;
    CREATE TABLE billing_admin_pins (
      actor_id TEXT PRIMARY KEY NOT NULL REFERENCES platform_users(id),
      pin_hash TEXT NOT NULL,
      failures INTEGER NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
      locked_until INTEGER NOT NULL DEFAULT 0
    ) STRICT;
    CREATE TABLE billing_pin_password_attempts (
      actor_id TEXT PRIMARY KEY NOT NULL REFERENCES platform_users(id),
      failures INTEGER NOT NULL CHECK (failures BETWEEN 1 AND 5),
      locked_until INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE billing_protected_operations (
      operation_id TEXT PRIMARY KEY NOT NULL,
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      action TEXT NOT NULL,
      record_id TEXT NOT NULL,
      applied_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE billing_settings_audit (
      id INTEGER PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES platform_users(id),
      organization_id TEXT REFERENCES organizations(id),
      action TEXT NOT NULL,
      revision INTEGER REFERENCES billing_setting_versions(revision),
      previous_revision INTEGER REFERENCES billing_setting_versions(revision),
      recorded_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX billing_settings_audit_company ON billing_settings_audit(organization_id,id DESC);
  `);
  for (const table of ['billing_setting_versions','billing_logo_assets','billing_protected_operations','billing_settings_audit']) {
    for (const action of ['UPDATE','DELETE']) {
      db.exec(`CREATE TRIGGER ${table}_no_${action.toLowerCase()} BEFORE ${action} ON ${table}
        BEGIN SELECT RAISE(ABORT,'Billing settings history is immutable'); END`);
    }
  }
  db.prepare('INSERT INTO billing_schema_migrations(version) VALUES (?)').run(version);
}
