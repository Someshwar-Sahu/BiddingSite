import type Database from 'better-sqlite3';

export function migrateVendorSecurity(db:Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS vendor_verified_emails (
      vendor_id TEXT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
      email TEXT NOT NULL, verified_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS vendor_security_tokens (
      digest TEXT PRIMARY KEY, vendor_id TEXT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL CHECK(purpose IN ('recover','verify_email')),
      email TEXT NOT NULL, expires_at INTEGER NOT NULL, UNIQUE(vendor_id,purpose)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS vendor_security_limits (
      key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS vendor_security_limit_expiry ON vendor_security_limits(expires_at);
    CREATE TABLE IF NOT EXISTS vendor_security_audit (
      id INTEGER PRIMARY KEY, vendor_id TEXT NOT NULL, actor_id TEXT,
      event TEXT NOT NULL, at INTEGER NOT NULL, reason TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS vendor_security_notices (
      id INTEGER PRIMARY KEY REFERENCES vendor_security_audit(id),
      email TEXT NOT NULL, next_attempt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      sent_at INTEGER
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS vendor_security_revoke_on_identity_change
    AFTER UPDATE OF email,status,approval_revoked ON vendors
    WHEN OLD.email<>NEW.email OR OLD.approval_revoked<>NEW.approval_revoked OR OLD.status<>NEW.status
    BEGIN
      DELETE FROM vendor_security_tokens WHERE vendor_id=NEW.id;
      DELETE FROM vendor_verified_emails WHERE vendor_id=NEW.id AND OLD.email<>NEW.email;
    END;
  `);
}
