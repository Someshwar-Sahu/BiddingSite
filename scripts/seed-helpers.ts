import crypto from 'crypto';
import path from 'path';
import type Database from 'better-sqlite3';
import { hashPassword } from '../src/auth.js';
import { initializeDatabase } from '../src/db.js';

export const DEMO_AUCTION_ID = 'LIVE-EPACK-2026';

const DEMO_ORG_ID = 'org_epack';
const DEMO_VENDOR_IDS = ['vnd_gold', 'vnd_bridge'] as const;
const DEMO_USER_IDS = ['usr_vnd_gold', 'usr_vnd_bridge'] as const;

export type SeedScenarioMode = 'live' | 'sniping' | 'waiting';

export function assertOptInAndOpenDb(requireConfirm = true): Database.Database {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ Refusing to run demo seeder in production (NODE_ENV=production).');
    process.exit(1);
  }

  if (requireConfirm) {
    const confirmed =
      process.argv.includes('--confirm') || process.env.ALLOW_DEMO_SEED === '1';
    if (!confirmed) {
      console.error('ℹ️ Demo seeders are opt-in to keep the database clean.');
      console.error('   Re-run with `-- --confirm` (e.g. `npm run seed:live -- --confirm`) or set `ALLOW_DEMO_SEED=1`.');
      process.exit(1);
    }
  }

  const dbPath = process.env.DATABASE_PATH || path.resolve('./auction.db');
  return initializeDatabase(dbPath);
}

export function seedDemoAuctionScenario(
  db: Database.Database,
  mode: SeedScenarioMode
): {
  auctionId: string;
  goldToken: string;
  bridgeToken: string;
  observerToken: string;
  pin: string;
} {
  const now = Date.now();
  const baseUrl = process.env.APP_BASE_URL || 'http://localhost:3000';
  const pin = process.env.SEED_DEMO_PIN || String(crypto.randomInt(100000, 999999));
  const vendorPinHash = hashPassword(pin);

  const goldToken = `tok_${crypto.randomBytes(16).toString('base64url')}`;
  const bridgeToken = `tok_${crypto.randomBytes(16).toString('base64url')}`;
  const observerToken = `tok_${crypto.randomBytes(16).toString('base64url')}`;

  let startTime: Date;
  let endTime: Date;
  let durationMinutes: number;
  let status: 'live' | 'scheduled';

  if (mode === 'live') {
    startTime = new Date(now - 10 * 60 * 1000);
    endTime = new Date(now + 35 * 60 * 1000);
    durationMinutes = 45;
    status = 'live';
  } else if (mode === 'sniping') {
    startTime = new Date(now - 15 * 60 * 1000);
    endTime = new Date(now + 55 * 1000);
    durationMinutes = 15;
    status = 'live';
  } else {
    startTime = new Date(now + 25 * 1000);
    endTime = new Date(startTime.getTime() + 30 * 60 * 1000);
    durationMinutes = 30;
    status = 'scheduled';
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM auctions WHERE id = ?').run(DEMO_AUCTION_ID);

    db.prepare(`
      INSERT OR IGNORE INTO organizations (id, name, gstin, email, phone)
      VALUES (?, 'Epack Petrochem Solutions Pvt Ltd', '03AAPCP3056IZE', 'procurement@epack.in', '9876543210')
    `).run(DEMO_ORG_ID);

    db.prepare(`
      INSERT INTO vendors (id, company_name, contact_person, email, phone, gstin, pan, password_hash, status)
      VALUES
        ('vnd_gold', 'Gold Global Fuels', 'Harsh Vardhan', 'goldglobalfuels@gmail.com', '9876543211', '27AAPFU0939F1ZV', 'AAPFU0939F', ?, 'approved'),
        ('vnd_bridge', 'RS Bridge Consultancy', 'Rahul Sharma', 'rsbridgeconsultancy@gmail.com', '9876543212', '27AAACR5055K1Z8', 'AAACR5055K', ?, 'approved')
      ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, status = 'approved'
    `).run(vendorPinHash, vendorPinHash);

    db.prepare(`
      INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name)
      VALUES
        ('usr_vnd_gold', 'goldglobalfuels@gmail.com', ?, 'vendor', NULL, 'Gold Global Fuels'),
        ('usr_vnd_bridge', 'rsbridgeconsultancy@gmail.com', ?, 'vendor', NULL, 'RS Bridge Consultancy')
      ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash
    `).run(vendorPinHash, vendorPinHash);

    db.prepare(`
      INSERT OR IGNORE INTO company_vendors (company_id, vendor_id)
      VALUES (?, 'vnd_gold'), (?, 'vnd_bridge')
    `).run(DEMO_ORG_ID, DEMO_ORG_ID);

    db.prepare(`
      INSERT INTO auctions (auction_type,
        id, title, customer_org_id, scheduled_start, scheduled_end,
        duration_minutes, anti_sniping_minutes, extension_step_minutes,
        max_buffer_minutes, current_end, status, category, delivery_location,
        payment_terms, delivery_timeline, compliance_requirements, special_instructions
      )
      VALUES ('reverse', ?, ?, ?, ?, ?, ?, ?, 3, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      DEMO_AUCTION_ID,
      'Live Reverse Auction: Bulk Industrial Packaging & Petrochem Solvents',
      DEMO_ORG_ID,
      startTime.toISOString(),
      endTime.toISOString(),
      durationMinutes,
      2,
      30,
      endTime.toISOString(),
      status,
      'Industrial Packaging & Petrochem',
      'Dahej Petrochem Complex (Gujarat)',
      '30 Days Net on Inspection',
      'Within 10 business days of PO dispatch',
      'ISO 9001:2015, CPCB Certified',
      'Reverse e-auction for bulk industrial requirements. Decrements strictly enforced.'
    );

    const hasBaselineBids = mode === 'live' || mode === 'sniping';
    const drumsBid = hasBaselineBids ? 1280 : null;
    const drumsL1 = hasBaselineBids ? 'vnd_gold' : null;
    const solventBid = hasBaselineBids ? 44500 : null;
    const solventL1 = hasBaselineBids ? 'vnd_bridge' : null;

    db.prepare(`
      INSERT INTO lots (
        id, auction_id, lot_number, product_name, category,
        quantity, uom, start_price, reserve_price, bid_step,
        current_best_bid, current_leading_bidder_id, status
      )
      VALUES
        ('lot_live_drums', ?, 1, 'HDPE Heavy Drums 200L (UN Certified)', 'Packaging', 2500, 'Nos', 1500, 1400, 10, ?, ?, 'open'),
        ('lot_live_solvent', ?, 2, 'Industrial Xylene Solvent Grade-A', 'Petrochemicals', 120, 'MT', 50000, 48000, 500, ?, ?, 'open'),
        ('lot_live_pallets', ?, 3, 'Heat-Treated Pine Wood Pallets (1200x1000mm)', 'Logistics Materials', 4000, 'Nos', 1050, 950, 5, NULL, NULL, 'open')
    `).run(
      DEMO_AUCTION_ID,
      drumsBid,
      drumsL1,
      DEMO_AUCTION_ID,
      solventBid,
      solventL1,
      DEMO_AUCTION_ID
    );

    if (mode === 'live') {
      const insertBid = db.prepare(`
        INSERT INTO bids (lot_id, vendor_id, amount, created_at)
        VALUES (?, ?, ?, ?)
      `);
      insertBid.run('lot_live_drums', 'vnd_bridge', 1380, new Date(now - 8 * 60 * 1000).toISOString());
      insertBid.run('lot_live_drums', 'vnd_gold', 1350, new Date(now - 6 * 60 * 1000).toISOString());
      insertBid.run('lot_live_drums', 'vnd_bridge', 1310, new Date(now - 4 * 60 * 1000).toISOString());
      insertBid.run('lot_live_drums', 'vnd_gold', 1280, new Date(now - 2 * 60 * 1000).toISOString());

      insertBid.run('lot_live_solvent', 'vnd_gold', 47000, new Date(now - 7 * 60 * 1000).toISOString());
      insertBid.run('lot_live_solvent', 'vnd_bridge', 46000, new Date(now - 5 * 60 * 1000).toISOString());
      insertBid.run('lot_live_solvent', 'vnd_gold', 45000, new Date(now - 3 * 60 * 1000).toISOString());
      insertBid.run('lot_live_solvent', 'vnd_bridge', 44500, new Date(now - 1 * 60 * 1000).toISOString());
    }

    db.prepare(`
      INSERT INTO auction_invites (id, auction_id, vendor_id, role, token, expires_at, is_revoked)
      VALUES
        ('inv_live_gold', ?, 'vnd_gold', 'vendor', ?, datetime('now', '+3 days'), 0),
        ('inv_live_bridge', ?, 'vnd_bridge', 'vendor', ?, datetime('now', '+3 days'), 0),
        ('inv_live_obs', ?, NULL, 'customer_observer', ?, datetime('now', '+3 days'), 0)
    `).run(DEMO_AUCTION_ID, goldToken, DEMO_AUCTION_ID, bridgeToken, DEMO_AUCTION_ID, observerToken);
  });

  tx();

  console.log(`📌 Auction ID: ${DEMO_AUCTION_ID}`);
  console.log(`🔗 Vendor A URL: ${baseUrl}/live-auction/${DEMO_AUCTION_ID}?key=${goldToken}`);
  console.log(`🔗 Vendor B URL: ${baseUrl}/live-auction/${DEMO_AUCTION_ID}?key=${bridgeToken}`);
  console.log(`🔗 Observer URL: ${baseUrl}/observer/${DEMO_AUCTION_ID}?key=${observerToken}`);
  console.log(`🔑 Supplier Login: ${baseUrl}/vendor/login (One-time PIN: ${pin})`);

  return { auctionId: DEMO_AUCTION_ID, goldToken, bridgeToken, observerToken, pin };
}

export function cleanDemoAuctionData(db: Database.Database): {
  auctionsRemoved: number;
  demoEntitiesRemoved: number;
} {
  let auctionsRemoved = 0;
  let demoEntitiesRemoved = 0;

  const tx = db.transaction(() => {
    auctionsRemoved = db.prepare('DELETE FROM auctions WHERE id = ?').run(DEMO_AUCTION_ID).changes;

    for (const userId of DEMO_USER_IDS) {
      demoEntitiesRemoved += db.prepare('DELETE FROM platform_users WHERE id = ?').run(userId).changes;
    }

    for (const vendorId of DEMO_VENDOR_IDS) {
      const refCount = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM bids WHERE vendor_id = ?) +
            (SELECT COUNT(*) FROM lots WHERE current_leading_bidder_id = ?) +
            (SELECT COUNT(*) FROM auction_invites WHERE vendor_id = ?) AS cnt`
        )
        .get(vendorId, vendorId, vendorId) as { cnt: number };

      if (refCount.cnt === 0) {
        demoEntitiesRemoved += db.prepare('DELETE FROM vendors WHERE id = ?').run(vendorId).changes;
      }
    }

    const orgRefs = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM auctions WHERE customer_org_id = ?) +
          (SELECT COUNT(*) FROM platform_users WHERE organization_id = ?) +
          (SELECT COUNT(*) FROM tender_requests WHERE customer_org_id = ?) +
          (SELECT COUNT(*) FROM tender_amendments WHERE customer_org_id = ?) AS cnt`
      )
      .get(DEMO_ORG_ID, DEMO_ORG_ID, DEMO_ORG_ID, DEMO_ORG_ID) as { cnt: number };

    if (orgRefs.cnt === 0) {
      demoEntitiesRemoved += db.prepare('DELETE FROM organizations WHERE id = ?').run(DEMO_ORG_ID).changes;
    }
  });

  tx();
  return { auctionsRemoved, demoEntitiesRemoved };
}
