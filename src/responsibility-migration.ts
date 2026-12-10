import type Database from 'better-sqlite3';

/** Runs with the existing startup transaction and foreign keys enabled. */
export function migrateResponsibilities(db: Database.Database) {
  const columns = new Set((db.pragma('table_info(tender_requests)') as {name:string}[]).map(column=>column.name));
  if (columns.has('responsibility_version')) return;
  for (const table of ['tender_requests', 'auctions']) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN responsible_user_id TEXT REFERENCES platform_users(id);
      ALTER TABLE ${table} ADD COLUMN responsibility_version INTEGER NOT NULL DEFAULT 0;
      CREATE INDEX ${table}_responsibility_work ON ${table}(customer_org_id,responsible_user_id,status);
      CREATE TRIGGER ${table}_responsibility_scope_insert BEFORE INSERT ON ${table}
        WHEN NEW.responsible_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM platform_users u WHERE u.id=NEW.responsible_user_id
          AND u.organization_id=NEW.customer_org_id AND u.role='customer')
        BEGIN SELECT RAISE(ABORT,'Responsibility must belong to a customer in the record company.'); END;
      CREATE TRIGGER ${table}_responsibility_scope_update BEFORE UPDATE OF responsible_user_id,customer_org_id ON ${table}
        WHEN NEW.responsible_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM platform_users u WHERE u.id=NEW.responsible_user_id
          AND u.organization_id=NEW.customer_org_id AND u.role='customer')
        BEGIN SELECT RAISE(ABORT,'Responsibility must belong to a customer in the record company.'); END;`);
  }
  db.exec(`
    ALTER TABLE auctions ADD COLUMN created_by_user_id TEXT;
    UPDATE tender_requests SET responsible_user_id=created_by_user_id, responsibility_version=1
    WHERE EXISTS (SELECT 1 FROM platform_users u WHERE u.id=tender_requests.created_by_user_id
      AND u.organization_id=tender_requests.customer_org_id AND u.role='customer');
    UPDATE auctions SET responsible_user_id=(SELECT MIN(t.responsible_user_id) FROM tender_requests t
        WHERE t.converted_auction_id=auctions.id AND t.customer_org_id=auctions.customer_org_id), responsibility_version=1
    WHERE (SELECT COUNT(*) FROM tender_requests t WHERE t.converted_auction_id=auctions.id
      AND t.customer_org_id=auctions.customer_org_id)=1
    AND EXISTS (SELECT 1 FROM tender_requests t WHERE t.converted_auction_id=auctions.id
      AND t.customer_org_id=auctions.customer_org_id AND t.responsible_user_id IS NOT NULL);
    UPDATE auctions SET created_by_user_id=(SELECT MIN(t.created_by_user_id) FROM tender_requests t
        WHERE t.converted_auction_id=auctions.id AND t.customer_org_id=auctions.customer_org_id)
    WHERE (SELECT COUNT(*) FROM tender_requests t WHERE t.converted_auction_id=auctions.id
      AND t.customer_org_id=auctions.customer_org_id)=1;

    CREATE TRIGGER tender_author_immutable BEFORE UPDATE OF created_by_user_id ON tender_requests
      WHEN NEW.created_by_user_id IS NOT OLD.created_by_user_id
      BEGIN SELECT RAISE(ABORT,'Original tender authorship cannot change.'); END;
    CREATE TRIGGER auction_author_immutable BEFORE UPDATE OF created_by_user_id ON auctions
      WHEN NEW.created_by_user_id IS NOT OLD.created_by_user_id
      BEGIN SELECT RAISE(ABORT,'Original auction authorship cannot change.'); END;

    CREATE TABLE procurement_responsibility_history (
      id TEXT PRIMARY KEY NOT NULL,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      record_kind TEXT NOT NULL CHECK (record_kind IN ('tender','auction')),
      record_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      previous_user_id TEXT,
      next_user_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (organization_id,record_kind,record_id,version)
    ) STRICT;
    CREATE TRIGGER procurement_responsibility_history_immutable_update BEFORE UPDATE ON procurement_responsibility_history
      BEGIN SELECT RAISE(ABORT,'Responsibility history is append-only.'); END;
    CREATE TRIGGER procurement_responsibility_history_immutable_delete BEFORE DELETE ON procurement_responsibility_history
      BEGIN SELECT RAISE(ABORT,'Responsibility history is append-only.'); END;

    ALTER TABLE notifications ADD COLUMN targeted INTEGER NOT NULL DEFAULT 0 CHECK (targeted IN (0,1));
    ALTER TABLE notifications ADD COLUMN dedupe_key TEXT;
    CREATE UNIQUE INDEX notifications_unique_event ON notifications(dedupe_key) WHERE dedupe_key IS NOT NULL;
    CREATE TABLE notification_recipients (
      notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      user_id TEXT NOT NULL,
      PRIMARY KEY (notification_id,organization_id,user_id)
    ) STRICT;
    CREATE INDEX notification_recipient_feed ON notification_recipients(organization_id,user_id,notification_id);
    CREATE TABLE notification_email_outbox (
      notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      user_id TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt INTEGER NOT NULL DEFAULT 0,
      claim_id TEXT,
      sent_at TEXT,
      cancelled_at TEXT,
      PRIMARY KEY (notification_id,organization_id,user_id)
    ) STRICT;
    CREATE INDEX notification_email_due ON notification_email_outbox(next_attempt) WHERE sent_at IS NULL AND cancelled_at IS NULL;
  `);
}
