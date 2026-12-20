import Database from 'better-sqlite3';
import { migrateBillingFoundation } from './billing/migrations.js';
import { migrateBillingSettings } from './billing/settings-schema.js';
import { migrateBillingFees } from './billing/fee-schema.js';
import { migrateQuotations } from './billing/quotation-schema.js';
import { migratePayments } from './billing/payment-schema.js';
import { migrateFinancialAuthorization } from './billing/authorization-schema.js';
import { migrateCancellation } from './billing/cancellation-schema.js';
import { migrateAuctionReferenceHistory } from './auction-reference.js';
import { migrateResponsibilities } from './responsibility-migration.js';
import { migrateVendorSecurity } from './vendor-security-schema.js';
import { migrateDocumentNumbers } from './billing/document-numbers.js';
import { migrateFeeConfirmations } from './billing/fee-confirmation-schema.js';
import {migrateLegalContactDrafts} from './legal-contact-drafts.js';

export function initializeDatabase(dbPath: string = ':memory:'): Database.Database {
  const db = new Database(dbPath);

  // Enable WAL mode for high concurrency and enforce foreign keys
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  // SQLite REPLACE must invoke delete triggers on protected billing history.
  db.pragma('recursive_triggers = ON');

  try {
    db.exec('BEGIN IMMEDIATE');
  // Execute DDL schema
  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gstin TEXT UNIQUE,
      email TEXT NOT NULL,
      phone TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS organization_facilities (
      id TEXT PRIMARY KEY,
      org_id TEXT REFERENCES organizations(id) ON DELETE CASCADE NOT NULL,
      facility_name TEXT NOT NULL,
      city TEXT NOT NULL,
      state TEXT NOT NULL,
      address TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vendors (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      contact_person TEXT NOT NULL DEFAULT 'Representative',
      email TEXT UNIQUE NOT NULL,
      phone TEXT NOT NULL DEFAULT 'N/A',
      gstin TEXT,
      pan TEXT,
      address TEXT,
      password_hash TEXT,
      onboarding_token TEXT,
      onboarding_type TEXT DEFAULT 'full',
      onboarding_token_expires_at DATETIME,
      status TEXT CHECK(status IN ('unregistered', 'pending_approval', 'approved', 'blacklisted')) DEFAULT 'approved',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    -- Pending email confirmation for suppliers provisioned without a real email.
    CREATE TABLE IF NOT EXISTS vendor_email_verifications (
      vendor_id TEXT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL,
      window_started_at DATETIME NOT NULL,
      send_count INTEGER NOT NULL DEFAULT 1,
      attempts_remaining INTEGER NOT NULL DEFAULT 5
    );

    CREATE TABLE IF NOT EXISTS auctions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      customer_org_id TEXT REFERENCES organizations(id),
      scheduled_start DATETIME NOT NULL,
      scheduled_end DATETIME NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      anti_sniping_minutes INTEGER NOT NULL DEFAULT 2,
      extension_step_minutes INTEGER NOT NULL DEFAULT 3,
      max_buffer_minutes INTEGER NOT NULL DEFAULT 30,
      current_end DATETIME NOT NULL,
      status TEXT CHECK(status IN ('scheduled', 'live', 'extended', 'ended', 'cancelled')) DEFAULT 'scheduled',
      category TEXT DEFAULT 'General Procurement',
      delivery_location TEXT,
      payment_terms TEXT,
      delivery_timeline TEXT,
      compliance_requirements TEXT,
      special_instructions TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS lots (
      id TEXT PRIMARY KEY,
      auction_id TEXT REFERENCES auctions(id) ON DELETE CASCADE NOT NULL,
      lot_number INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      category TEXT,
      quantity REAL NOT NULL,
      uom TEXT NOT NULL,
      start_price REAL NOT NULL,
      reserve_price REAL NOT NULL,
      bid_decrement REAL NOT NULL,
      specifications TEXT,
      current_lowest_bid REAL,
      current_l1_vendor_id TEXT REFERENCES vendors(id),
      status TEXT CHECK(status IN ('open', 'extended', 'closed')) DEFAULT 'open',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS bids (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lot_id TEXT REFERENCES lots(id) ON DELETE CASCADE NOT NULL,
      vendor_id TEXT REFERENCES vendors(id) NOT NULL,
      amount REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS auction_invites (
      id TEXT PRIMARY KEY,
      auction_id TEXT REFERENCES auctions(id) ON DELETE CASCADE NOT NULL,
      vendor_id TEXT REFERENCES vendors(id),
      role TEXT CHECK(role IN ('vendor', 'customer_observer')) NOT NULL,
      token TEXT UNIQUE NOT NULL,
      expires_at DATETIME NOT NULL,
      is_revoked INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS company_vendors (
      company_id TEXT REFERENCES organizations(id) ON DELETE CASCADE,
      vendor_id TEXT REFERENCES vendors(id) ON DELETE CASCADE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (company_id, vendor_id)
    );

    CREATE TABLE IF NOT EXISTS tender_requests (
      id TEXT PRIMARY KEY,
      request_number TEXT UNIQUE NOT NULL,
      customer_org_id TEXT REFERENCES organizations(id),
      company_name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'General Procurement',
      target_date DATETIME,
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      delivery_location TEXT,
      special_terms TEXT,
      payment_terms TEXT,
      delivery_timeline TEXT,
      compliance_requirements TEXT,
      special_instructions TEXT,
      lots_json TEXT NOT NULL,
      suggested_vendors_json TEXT,
      status TEXT CHECK(status IN ('pending_review', 'approved', 'rejected')) DEFAULT 'pending_review',
      customer_approved INTEGER DEFAULT 0,
      customer_approved_at DATETIME,
      admin_revised INTEGER DEFAULT 0,
      admin_revised_at DATETIME,
      rejection_reason TEXT,
      converted_auction_id TEXT REFERENCES auctions(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS platform_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT CHECK(role IN ('admin', 'customer', 'vendor')) NOT NULL,
      organization_id TEXT REFERENCES organizations(id),
      full_name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS customer_registration_requests (
      id TEXT PRIMARY KEY,
      company_name TEXT NOT NULL,
      applicant_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      gstin TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved_existing','approved_new','rejected')),
      company_id TEXT REFERENCES organizations(id),
      decided_by TEXT,
      decision_reason TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      decided_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS registration_one_pending_email
      ON customer_registration_requests(email) WHERE status='pending';

    CREATE TABLE IF NOT EXISTS tender_specification_history (
      tender_id TEXT NOT NULL,
      specification_version INTEGER NOT NULL,
      specification_json TEXT NOT NULL,
      buyer_approved_version INTEGER,
      buyer_approved_at TEXT,
      admin_reviewed_version INTEGER,
      admin_reviewed_at TEXT,
      admin_reviewed_by TEXT,
      archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(tender_id,specification_version)
    );

    CREATE TABLE IF NOT EXISTS customer_registration_credentials (
      request_id TEXT PRIMARY KEY REFERENCES customer_registration_requests(id),
      password_hash TEXT,
      verification_digest TEXT UNIQUE,
      verification_expires_at INTEGER,
      verified_at TEXT,
      resend_after INTEGER NOT NULL DEFAULT 0,
      user_id TEXT UNIQUE REFERENCES platform_users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS customer_registration_sessions (
      digest TEXT PRIMARY KEY,
      request_id TEXT NOT NULL REFERENCES customer_registration_credentials(request_id),
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS employee_access_history (
      id TEXT PRIMARY KEY,
      organization_id TEXT NOT NULL REFERENCES organizations(id),
      employee_id TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('deactivate','emergency_deactivate','reactivate','rotate_activation')),
      reason TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS employee_access_history_membership ON employee_access_history(organization_id,employee_id,created_at);

    CREATE TABLE IF NOT EXISTS tender_amendments (
      id TEXT PRIMARY KEY,
      auction_id TEXT REFERENCES auctions(id) ON DELETE CASCADE NOT NULL,
      customer_org_id TEXT REFERENCES organizations(id) NOT NULL,
      amendment_type TEXT CHECK(amendment_type IN ('reschedule', 'quantity_ceiling', 'delivery_terms', 'comprehensive', 'general')) NOT NULL,
      details_json TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT CHECK(status IN ('pending_review', 'approved', 'rejected')) DEFAULT 'pending_review',
      admin_notes TEXT,
      applied_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS tender_amendments_company_history
      ON tender_amendments(customer_org_id,created_at DESC);

    CREATE TABLE IF NOT EXISTS user_sessions (
      session_id TEXT PRIMARY KEY,
      user_id REFERENCES platform_users(id) ON DELETE CASCADE NOT NULL,
      role TEXT NOT NULL,
      organization_id TEXT,
      expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_role TEXT CHECK(recipient_role IN ('admin', 'customer', 'all')) NOT NULL,
      recipient_org_id TEXT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT CHECK(type IN ('tender_request_new', 'tender_request_revised', 'tender_request_approved', 'tender_request_rejected', 'amendment_request', 'amendment_decision', 'auction_live', 'auction_concluded')) NOT NULL,
      reference_id TEXT,
      target_url TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Additive master-data and administrative audit tables; existing records stay untouched.
  db.exec(`
    CREATE TABLE IF NOT EXISTS organization_categories (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      name TEXT NOT NULL COLLATE NOCASE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(org_id, name)
    );
    CREATE TABLE IF NOT EXISTS notification_user_states (
      notification_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_dismissed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(notification_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS supplier_deletion_audit (
      id INTEGER PRIMARY KEY,
      vendor_id TEXT NOT NULL,
      admin_user_id TEXT NOT NULL,
      removed_bid_count INTEGER NOT NULL,
      affected_lots_json TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS auction_admin_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      admin_user_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('end', 'extend', 'cancel')),
      reason TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      minutes INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  for (const [table, name, type] of [
    ['platform_users', 'managed_employee', 'INTEGER NOT NULL DEFAULT 0'],
    ['tender_requests', 'created_by_user_id', 'TEXT'],
    ['tender_requests', 'specification_version', 'INTEGER NOT NULL DEFAULT 1'],
    ['tender_requests', 'buyer_approved_version', 'INTEGER'],
    ['tender_requests', 'admin_reviewed_version', 'INTEGER'],
    ['tender_requests', 'admin_reviewed_at', 'TEXT'],
    ['tender_requests', 'admin_reviewed_by', 'TEXT'],
    ['tender_requests', 'changed_specification_fields', "TEXT NOT NULL DEFAULT '[]'"],
    ['tender_amendments', 'requested_by_name', 'TEXT'],
    ['tender_amendments', 'requested_snapshot_json', 'TEXT'],
    ['tender_amendments', 'applied_snapshot_json', 'TEXT'],
    ['tender_amendments', 'decided_at', 'TEXT'],
    ['lots', 'specifications', 'TEXT'],
    ['tender_requests', 'payment_terms', 'TEXT'],
    ['tender_requests', 'delivery_timeline', 'TEXT'],
    ['tender_requests', 'compliance_requirements', 'TEXT'],
    ['tender_requests', 'special_instructions', 'TEXT'],
    ['tender_requests', 'instructions_explicit', 'INTEGER NOT NULL DEFAULT 0'],
  ]) {
    const existing = new Set((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((col) => col.name));
    if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }

  // Defensive migrations for existing SQLite databases
    // 0. Migrate notifications table defensively
    db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        recipient_role TEXT CHECK(recipient_role IN ('admin', 'customer', 'all')) NOT NULL,
        recipient_org_id TEXT,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        type TEXT CHECK(type IN ('tender_request_new', 'tender_request_revised', 'tender_request_approved', 'tender_request_rejected', 'amendment_request', 'amendment_decision', 'auction_live', 'auction_concluded')) NOT NULL,
        reference_id TEXT,
        target_url TEXT,
        is_read INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
    // 1. Migrate tender_requests
    const reqInfo = db.prepare("PRAGMA table_info('tender_requests')").all() as any[];
    const reqCols = new Set(reqInfo.map((c) => c.name));

    if (!reqCols.has('customer_approved')) {
      db.exec('ALTER TABLE tender_requests ADD COLUMN customer_approved INTEGER DEFAULT 0;');
    }
    if (!reqCols.has('customer_approved_at')) {
      db.exec('ALTER TABLE tender_requests ADD COLUMN customer_approved_at DATETIME;');
    }
    if (!reqCols.has('admin_revised')) {
      db.exec('ALTER TABLE tender_requests ADD COLUMN admin_revised INTEGER DEFAULT 0;');
    }
    if (!reqCols.has('admin_revised_at')) {
      db.exec('ALTER TABLE tender_requests ADD COLUMN admin_revised_at DATETIME;');
    }
    if (!reqCols.has('rejection_reason')) {
      db.exec('ALTER TABLE tender_requests ADD COLUMN rejection_reason TEXT;');
    }

    // 2. Migrate auctions
    const aucInfo = db.prepare("PRAGMA table_info('auctions')").all() as any[];
    const aucCols = new Set(aucInfo.map((c) => c.name));

    if (!aucCols.has('delivery_location')) {
      db.exec('ALTER TABLE auctions ADD COLUMN delivery_location TEXT;');
    }
    if (!aucCols.has('category')) {
      db.exec("ALTER TABLE auctions ADD COLUMN category TEXT DEFAULT 'General Procurement';");
    }
    if (!aucCols.has('special_instructions')) {
      db.exec('ALTER TABLE auctions ADD COLUMN special_instructions TEXT;');
    }
    if (!aucCols.has('payment_terms')) {
      db.exec('ALTER TABLE auctions ADD COLUMN payment_terms TEXT;');
    }
    if (!aucCols.has('delivery_timeline')) {
      db.exec('ALTER TABLE auctions ADD COLUMN delivery_timeline TEXT;');
    }
    if (!aucCols.has('compliance_requirements')) {
      db.exec('ALTER TABLE auctions ADD COLUMN compliance_requirements TEXT;');
    }

    // 3. Migrate vendors (Add password_hash, address, onboarding columns)
    const vndInfo = db.prepare("PRAGMA table_info('vendors')").all() as any[];
    const vndCols = new Set(vndInfo.map((c) => c.name));
    if (!vndCols.has('approval_revoked')) {
      db.exec('ALTER TABLE vendors ADD COLUMN approval_revoked INTEGER NOT NULL DEFAULT 0;');
    }
    if (!vndCols.has('password_hash')) {
      db.exec('ALTER TABLE vendors ADD COLUMN password_hash TEXT;');
    }
    if (!vndCols.has('approval_revoked')) {
      db.exec("UPDATE vendors SET approval_revoked = 1 WHERE status = 'unregistered' AND password_hash IS NOT NULL");
    }
    if (!vndCols.has('address')) {
      db.exec('ALTER TABLE vendors ADD COLUMN address TEXT;');
    }
    if (!vndCols.has('onboarding_token')) {
      db.exec('ALTER TABLE vendors ADD COLUMN onboarding_token TEXT;');
    }
    if (!vndCols.has('onboarding_type')) {
      db.exec("ALTER TABLE vendors ADD COLUMN onboarding_type TEXT DEFAULT 'full';");
    }
    if (!vndCols.has('onboarding_token_expires_at')) {
      db.exec('ALTER TABLE vendors ADD COLUMN onboarding_token_expires_at DATETIME;');
    }
    if (!vndCols.has('token_history')) {
      db.exec('ALTER TABLE vendors ADD COLUMN token_history TEXT;');
    }

    // 4. Migrate platform_users (job_title, phone, status)
    const usrInfo = db.prepare("PRAGMA table_info('platform_users')").all() as any[];
    const usrCols = new Set(usrInfo.map((c) => c.name));
    if (!usrCols.has('job_title')) {
      db.exec("ALTER TABLE platform_users ADD COLUMN job_title TEXT DEFAULT 'Member';");
    }
    if (!usrCols.has('phone')) {
      db.exec("ALTER TABLE platform_users ADD COLUMN phone TEXT DEFAULT '';");
    }
    if (!usrCols.has('status')) {
      db.exec("ALTER TABLE platform_users ADD COLUMN status TEXT DEFAULT 'active';");
    }
    if (!usrCols.has('activation_token')) {
      db.exec('ALTER TABLE platform_users ADD COLUMN activation_token TEXT;');
    }
    if (!usrCols.has('activation_token_expires_at')) {
      db.exec('ALTER TABLE platform_users ADD COLUMN activation_token_expires_at DATETIME;');
    }

    // 5. Vendor Team Members Table
    db.exec(`
      CREATE TABLE IF NOT EXISTS vendor_team_members (
        id TEXT PRIMARY KEY,
        vendor_id TEXT REFERENCES vendors(id) ON DELETE CASCADE NOT NULL,
        full_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT,
        role TEXT CHECK(role IN ('primary_bidder', 'commercial_lead', 'technical_evaluator', 'observer')) DEFAULT 'primary_bidder',
        status TEXT DEFAULT 'active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6. Migrate organizations (setup_token, setup_token_expires_at)
    const orgInfo = db.prepare("PRAGMA table_info('organizations')").all() as any[];
    const orgCols = new Set(orgInfo.map((c) => c.name));
    if (!orgCols.has('setup_token')) {
      db.exec('ALTER TABLE organizations ADD COLUMN setup_token TEXT;');
    }
    if (!orgCols.has('setup_token_expires_at')) {
      db.exec('ALTER TABLE organizations ADD COLUMN setup_token_expires_at DATETIME;');
    }
    migrateBillingFoundation(db);
    migrateBillingSettings(db);
    migrateBillingFees(db);
    migrateQuotations(db);
    migratePayments(db);
    migrateFinancialAuthorization(db);
    migrateCancellation(db);
    migrateResponsibilities(db);
    migrateAuctionReferenceHistory(db);
    migrateVendorSecurity(db);
    migrateDocumentNumbers(db);
    migrateFeeConfirmations(db);
    migrateLegalContactDrafts(db);
    db.exec('COMMIT');
  } catch (migErr) {
    if (db.inTransaction) db.exec('ROLLBACK');
    db.close();
    throw new Error('NexTrade database schema migration failed; startup stopped to protect data.', {cause:migErr});
  }

  return db;
}
