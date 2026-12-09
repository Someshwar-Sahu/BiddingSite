import { Router } from 'express';
import Database from 'better-sqlite3';
import { generateMagicToken, buildAccessUrl } from '../magic-link.js';
import { validAuctionLots, isTerminalAuction, optionalTextUpdate } from '../auction-validation.js';
import { issueAuctionInvitation, refreshActiveInvitations } from '../auction-invitations.js';
import { processAuctionVendors, SupplierSuspendedError } from './admin-auctions.routes.js';
import { generateAuctionSettlementPdfFromDb } from '../report-generator.js';
import { requireCustomerAuth, requireAdminAuth } from '../auth.js';
import { revokeEmployeeAccess } from '../employee-access.js';
import { ProvisioningError } from '../customer-provisioning.js';
import { parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';
import { Server as SocketIOServer } from 'socket.io';
import { createNotification } from '../notifications.js';
import { STANDARD_PROCUREMENT_CATEGORIES } from '../procurement-categories.js';
import { sendSupplierOnboardingInviteEmail, sendAuctionInvitationEmail, sendCustomerActivationEmail } from '../email-service.js';
import { upsertAndLinkVendor, dispatchVendorOnboardingEmails, resolveOnboardingType, buildVendorOnboardingUrl, isPlaceholderVendorEmail } from '../vendor-onboarding.js';

function safeJsonParse<T>(val: any, fallback: T): T {
  if (!val) return fallback;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function validTenderSchedule(start: unknown, duration: unknown): boolean {
  if (typeof start !== 'string' || (typeof duration !== 'number' && typeof duration !== 'string')) return false;
  const minutes = Number(duration);
  const startTime = Date.parse(start);
  const endTime = new Date(startTime + minutes * 60000).getTime();
  return Number.isFinite(minutes) && minutes > 0 && Number.isFinite(endTime) && endTime > startTime;
}

class InvalidAmendment extends Error {}

function hasAmendmentChanges(type: string, details: any): boolean {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return false;
  const schedule = details.new_scheduled_start != null || details.duration_minutes != null;
  const lots = Array.isArray(details.lots) && details.lots.length > 0;
  const delivery = typeof details.delivery_location === 'string' || typeof details.special_instructions === 'string';
  return type === 'general' || (type === 'reschedule' && schedule) || (type === 'quantity_ceiling' && lots) || (type === 'delivery_terms' && delivery) || (type === 'comprehensive' && (schedule || lots || delivery));
}

function getNextSequenceSuffix(ids: string[]): number {
  let maxSeq = 0;
  for (const id of ids) {
    const parts = id.split('-');
    const num = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(num) && num > maxSeq) maxSeq = num;
  }
  return maxSeq + 1;
}

export function createCustomerRequestsRouter(db: Database.Database, io?: SocketIOServer): Router {
  const router = Router();

  // Ensure table existence defensively on router mount
  try {
    db.exec(`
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
    `);
  } catch (e) {
    // Handled if exists
  }

  const custAuth = requireCustomerAuth(db);
  const adminAuth = requireAdminAuth(db);

  const requireSessionOrgId = (req: any, res: any): string | null => {
    const orgId = req.customerOrgId || req.customerUser?.organization_id;
    if (!orgId) {
      res.status(401).json({ error: 'Valid corporate buyer session required.' });
      return null;
    }
    return orgId;
  };

  router.use('/customer', custAuth);
  router.use('/admin', adminAuth);

  const canEditTender = (req: any, creator: string|null) =>
    !req.customerUser?.managedEmployee || creator === req.customerUser.userId;
  const canAmendAuction = (req: any, auctionId: string) => !req.customerUser?.managedEmployee ||
    Boolean(db.prepare(`SELECT 1 FROM tender_requests WHERE converted_auction_id=? AND customer_org_id=?
      AND created_by_user_id=?`).get(auctionId, req.customerOrgId, req.customerUser.userId));

  router.use(['/customer/categories','/customer/facilities','/customer/vendors'], (req,res,next)=>{
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && (req as any).customerUser?.managedEmployee) {
      return res.status(403).json({error:'Company directory changes require the company account.'});
    }
    next();
  });

  router.get('/customer/categories', (req, res) => {
    const orgId = requireSessionOrgId(req, res); if (!orgId) return;
    const own = db.prepare('SELECT name FROM organization_categories WHERE org_id = ? ORDER BY name COLLATE NOCASE')
      .all(orgId) as {name:string}[];
    res.json({categories: [...new Set([...STANDARD_PROCUREMENT_CATEGORIES, ...own.map(x => x.name)])]});
  });
  router.post('/customer/categories', (req, res) => {
    const orgId = requireSessionOrgId(req, res); if (!orgId) return;
    const name = String(req.body?.name || '').trim().replace(/\s+/g,' ');
    if (name.length < 3 || name.length > 80) return res.status(400).json({error: 'Category must be 3–80 characters.'});
    if (!STANDARD_PROCUREMENT_CATEGORIES.some(x => x.toLowerCase() === name.toLowerCase())) {
      db.prepare('INSERT OR IGNORE INTO organization_categories (id, org_id, name) VALUES (?, ?, ?)')
        .run(`cat_${Date.now()}_${Math.random().toString(36).slice(2,7)}`, orgId, name);
    }
    res.json({success: true, name});
  });
  router.get('/admin/companies/:id/master-data', (req, res) => {
    const org = db.prepare('SELECT id FROM organizations WHERE id = ?').get(req.params.id);
    if (!org) return res.status(404).json({error: 'Organization not found.'});
    const facilities = db.prepare('SELECT id, facility_name, city, state, address FROM organization_facilities WHERE org_id = ? ORDER BY facility_name')
      .all(req.params.id);
    const own = db.prepare('SELECT name FROM organization_categories WHERE org_id = ? ORDER BY name')
      .all(req.params.id) as {name:string}[];
    res.json({facilities, categories: [...new Set([...STANDARD_PROCUREMENT_CATEGORIES, ...own.map(x => x.name)])]});
  });

  // 0. Retrieve Authenticated Corporate Buyer Profile, Facilities & Approved Vendor Pool
  router.get('/customer/profile', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;

      const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as any;
      if (!org) {
        return res.status(404).json({ error: 'Corporate organization not found.' });
      }

      // Facilities / Plants
      const facilities = db
        .prepare('SELECT * FROM organization_facilities WHERE org_id = ? ORDER BY facility_name ASC')
        .all(org.id) as any[];

      // Pre-approved vendor pool
      const vendorPool = db
        .prepare(`
          SELECT v.id, v.company_name, v.contact_person, v.email, v.phone, v.status, v.gstin, v.pan 
          FROM vendors v 
          JOIN company_vendors cv ON v.id = cv.vendor_id 
          WHERE cv.company_id = ? AND v.status = 'approved'
          ORDER BY v.company_name ASC
        `)
        .all(org.id) as any[];

      // Recent tender requests
      const recentRequests = db
        .prepare(`
          SELECT id, request_number, title, status, created_at, converted_auction_id 
          FROM tender_requests 
          WHERE customer_org_id = ? 
          ORDER BY created_at DESC 
          LIMIT 5
        `)
        .all(org.id) as any[];

      res.json({
        organization: (({setup_token, setup_token_expires_at, ...safe}) => safe)(org),
        manageCompanyDirectory: !(req as any).customerUser?.managedEmployee,
        facilities,
        vendorPool,
        recentRequests,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 0.2 Retrieve Organization Team Members
  router.get('/customer/team', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;
      const team = db
        .prepare(`
          SELECT id, email, full_name, role, job_title, phone, status, created_at 
          FROM platform_users 
          WHERE organization_id = ?
          ORDER BY created_at ASC
        `)
        .all(orgId);
      res.json({ team });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 0.3 Add Organization Team Member (Tokenized Self-Activation)
  router.post('/customer/team', async (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;
      const actor = (req as any).customerUser;
      const orgOwner = db.prepare('SELECT email FROM organizations WHERE id = ?').get(orgId) as {email:string} | undefined;
      if (!orgOwner || String(actor?.email || '').toLowerCase() !== orgOwner.email.toLowerCase()) {
        return res.status(403).json({ error: 'Only the primary corporate account can invite team members.' });
      }
      const { email, full_name, job_title, phone } = req.body;
      if (!email || !full_name) {
        return res.status(400).json({ error: 'Email and full name are required.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      const existing = db.prepare('SELECT id FROM platform_users WHERE LOWER(email) = ?').get(cleanEmail);
      if (existing) {
        return res.status(400).json({ error: 'A user with this email already exists in the system.' });
      }

      const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as any;
      if (!org) {
        return res.status(404).json({ error: 'Corporate organization not found.' });
      }
      const uId = `usr_team_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const activationToken = `ctok_${generateMagicToken()}`;
      const activationExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

      db.prepare(`
        INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name, job_title, phone, status, activation_token, activation_token_expires_at)
        VALUES (?, ?, '', 'customer', ?, ?, ?, ?, 'pending_activation', ?, ?)
      `).run(
        uId,
        cleanEmail,
        orgId,
        full_name.trim(),
        (job_title || 'Procurement Officer').trim(),
        (phone || '').trim(),
        activationToken,
        activationExpiresAt
      );

      const baseUrl = (process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
      const setupUrl = `${baseUrl}/customer/setup-password?token=${activationToken}`;
      const emailResult = await sendCustomerActivationEmail(
        cleanEmail,
        org?.name || 'Corporate Organization',
        full_name.trim(),
        setupUrl,
        true
      );

      res.json({
        success: true,
        member: {
          id: uId,
          email: cleanEmail,
          full_name: full_name.trim(),
          job_title: (job_title || 'Procurement Officer').trim(),
          status: 'pending_activation',
        },
        setupUrl,
        emailSent: emailResult.success,
        message: 'Team member invited. Activation email dispatched to set private password.',
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 0.4 Delete Organization Team Member
  router.delete('/customer/team/:id', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;
      const currentUserId = (req as any).customerUser?.userId || (req as any).customerUser?.id;
      const user = db
        .prepare("SELECT id, email FROM platform_users WHERE id = ? AND organization_id = ? AND role = 'customer'")
        .get(req.params.id, orgId) as any;
      if (!user) return res.status(404).json({ error: 'Team member not found.' });
      if (currentUserId && user.id === currentUserId) {
        return res.status(400).json({ error: 'Cannot delete your own active account.' });
      }
      const org = db.prepare('SELECT email FROM organizations WHERE id = ?').get(orgId) as { email: string } | undefined;
      const actor = db.prepare("SELECT email FROM platform_users WHERE id = ? AND role = 'customer'")
        .get(currentUserId) as { email: string } | undefined;
      // The original corporate owner cannot be deleted by a delegated teammate.
      if (org && user.email.toLowerCase() === org.email.toLowerCase()) {
        return res.status(403).json({ error: 'The primary corporate account cannot be removed.' });
      }
      if (!org || !actor || actor.email.toLowerCase() !== org.email.toLowerCase()) {
        return res.status(403).json({ error: 'Only the primary corporate account can remove team members.' });
      }

      revokeEmployeeAccess(db,io,orgId,user.id,currentUserId,'Company account removed procurement access.',false);

      res.json({ success: true, message: 'Team member removed from organization.' });
    } catch (err: any) {
      res.status(err instanceof ProvisioningError?err.status:400).json({ error: err.message });
    }
  });

  // 0.1 Corporate Customer Executive Command Center & Dashboard
  router.get('/customer/dashboard', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;

      const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as any;
      if (!org) {
        return res.status(404).json({ error: 'No corporate organization found.' });
      }

      const baseUrl = process.env.APP_BASE_URL || 'http://localhost:3000';

      // 1. Fetch All Auctions for this Org
      const auctions = db.prepare(`
        SELECT a.*,
          (SELECT token FROM auction_invites WHERE auction_id = a.id AND role = 'customer_observer' AND is_revoked = 0 AND julianday(expires_at) > julianday('now') LIMIT 1) as observer_token
        FROM auctions a
        WHERE a.customer_org_id = ?
        ORDER BY a.created_at DESC
      `).all(org.id) as any[];

      let totalCommittedSpend = 0;
      let totalBaselineBudget = 0;
      let totalSavings = 0;

      const enrichedAuctions = auctions.map((auc) => {
        if (!isTerminalAuction(auc.status) && parseUtcTimestamp(auc.current_end).getTime() <= Date.now()) {
          closeExpiredAuction(db, auc.id);
          auc.status = 'ended';
        }
        if (!isTerminalAuction(auc.status) && !auc.observer_token) {
          const history = db.prepare("SELECT 1 FROM auction_invites WHERE auction_id=? AND role='customer_observer' LIMIT 1").get(auc.id);
          if (!history) auc.observer_token = issueAuctionInvitation(db, auc.id, 'customer_observer', null).token;
        }

        const lots = db.prepare(`
          SELECT l.*, v.company_name as l1_vendor_name 
          FROM lots l 
          LEFT JOIN vendors v ON l.current_l1_vendor_id = v.id 
          WHERE l.auction_id = ?
          ORDER BY l.lot_number ASC
        `).all(auc.id) as any[];

        let aucSpend = 0;
        let aucReserve = 0;
        let aucSavings = 0;

        lots.forEach((lot) => {
          const qty = Number(lot.quantity) || 0;
          const reserve = Number(lot.reserve_price) || 0;
          const bid = Number(lot.current_lowest_bid);
          aucReserve += reserve * qty;
          // No bid or above-reserve bids are not a completed/procured saving.
          if (auc.status !== 'cancelled' && Number.isFinite(bid) && bid > 0 && bid <= reserve) {
            aucSpend += bid * qty;
            aucSavings += (reserve - bid) * qty;
          }
        });
        if (auc.status === 'ended') {
          totalCommittedSpend += aucSpend;
          totalBaselineBudget += aucReserve;
          totalSavings += aucSavings;
        }

        return {
          ...auc,
          lots,
          totalReserve: aucReserve,
          totalSpend: aucSpend,
          savings: aucSavings,
          observerUrl: `${baseUrl}/observer/${encodeURIComponent(auc.id)}`,
        };
      });

      const activeAuctions = enrichedAuctions.filter((a) => a.status === 'live' || a.status === 'scheduled' || a.status === 'extended');
      const concludedAuctions = enrichedAuctions.filter((a) => isTerminalAuction(a.status));

      // 2. Tender Requests Pipeline (strictly scoped to authenticated org)
      const tenderRequests = db.prepare(`
        SELECT * FROM tender_requests 
        WHERE customer_org_id = ?
        ORDER BY created_at DESC
      `).all(org.id).map((r: any) => ({
        ...r,
        lots: safeJsonParse(r.lots_json, []),
        suggested_vendors: safeJsonParse(r.suggested_vendors_json, [])
      }));

      // 3. Plant Facilities
      const facilities = db.prepare(`
        SELECT * FROM organization_facilities 
        WHERE org_id = ? 
        ORDER BY facility_name ASC
      `).all(org.id) as any[];

      // 4. Authorized Corporate Vendor Pool (Approved, Pending Review & Invited)
      const vendorPool = db.prepare(`
        SELECT v.id, v.company_name, v.contact_person, v.email, v.phone, v.status, v.gstin, v.pan, v.onboarding_type
        FROM vendors v 
        JOIN company_vendors cv ON v.id = cv.vendor_id 
        WHERE cv.company_id = ? AND v.status != 'blacklisted'
        ORDER BY v.company_name ASC
      `).all(org.id) as any[];

      // 5. Tender Amendment Requests
      let amendments: any[] = [];
      try {
        amendments = db.prepare(`
          SELECT ta.*, a.title as auction_title, a.status as auction_status,
                 a.scheduled_start, a.duration_minutes, a.delivery_location
          FROM tender_amendments ta
          LEFT JOIN auctions a ON ta.auction_id = a.id
          WHERE ta.customer_org_id = ?
          ORDER BY ta.created_at DESC
        `).all(org.id).map((a: any) => ({
          ...a,
          details: safeJsonParse(a.details_json, {})
        }));
      } catch (amdErr) {
        console.warn('Amendments query fallback:', amdErr);
      }

      const savingsPercent = totalBaselineBudget > 0 ? ((totalSavings / totalBaselineBudget) * 100).toFixed(1) : '0.0';

      res.json({
        organization: (({setup_token, setup_token_expires_at, ...safe}) => safe)(org),
        kpis: {
          totalCommittedSpend,
          totalBaselineBudget,
          totalSavings,
          savingsPercent,
          activeCount: activeAuctions.length,
          concludedCount: concludedAuctions.length,
          pendingRequestsCount: tenderRequests.filter((r) => r.status === 'pending_review').length,
          facilityCount: facilities.length,
          vendorCount: vendorPool.length,
          amendmentsCount: amendments.length,
          pendingAmendmentsCount: amendments.filter((a) => a.status === 'pending_review').length
        },
        manageCompanyDirectory: !(req as any).customerUser?.managedEmployee,
        activeAuctions: activeAuctions.map(a=>({...a,can_amend:canAmendAuction(req,a.id)})),
        concludedAuctions,
        tenderRequests: tenderRequests.map(r=>({...r,can_modify:canEditTender(req,r.created_by_user_id)})),
        facilities,
        vendorPool,
        amendments
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 0.2 Detailed Tender Audit, Lots & Settlement Console (The Middle Page)
  router.get('/customer/auctions/:id', (req, res) => {
    try {
      const orgId = (req as any).customerOrgId;
      if (!orgId) return res.status(401).json({ error: 'Customer session required.' });

      const auctionId = req.params.id;

      const auction = db.prepare(`
        SELECT a.*, o.name as customer_name, o.gstin as customer_gstin
        FROM auctions a
        LEFT JOIN organizations o ON a.customer_org_id = o.id
        WHERE a.id = ? AND a.customer_org_id = ?
      `).get(auctionId, orgId) as any;

      if (!auction) {
        return res.status(404).json({ error: 'Auction not found or unauthorized for this corporate organization.' });
      }

      // Dynamic timer auto-sync
      if (auction.status === 'live' || auction.status === 'extended') {
        const endTime = parseUtcTimestamp(auction.current_end);
        if (endTime && Date.now() >= endTime.getTime()) {
          closeExpiredAuction(db, auction.id);
          auction.status = 'ended';
        }
      }

      // Lots with winning supplier details
      const lots = db.prepare(`
        SELECT l.*, v.company_name as l1_vendor_name, v.contact_person as l1_contact, v.phone as l1_phone, v.email as l1_email
        FROM lots l
        LEFT JOIN vendors v ON l.current_l1_vendor_id = v.id
        WHERE l.auction_id = ?
        ORDER BY l.lot_number ASC
      `).all(auctionId) as any[];

      // Full chronological bid history
      const bids = db.prepare(`
        SELECT b.id, b.amount, b.created_at, v.company_name as vendor_name, l.product_name, l.uom, l.reserve_price
        FROM bids b
        JOIN lots l ON b.lot_id = l.id
        JOIN vendors v ON b.vendor_id = v.id
        WHERE l.auction_id = ?
        ORDER BY b.created_at DESC
      `).all(auctionId) as any[];

      // Participating / Invited suppliers
      const invitedVendors = db.prepare(`
        SELECT v.id, v.company_name, v.contact_person, v.email, v.phone, v.gstin, ai.role, MAX(ai.created_at) as invited_at
        FROM auction_invites ai
        JOIN vendors v ON ai.vendor_id = v.id
        WHERE ai.auction_id = ? AND ai.role = 'vendor' AND ai.is_revoked = 0
        GROUP BY v.id
      `).all(auctionId) as any[];

      // Calculate totals
      let totalReserve = 0;
      let totalCommittedSpend = 0;
      let totalSavings = 0;
      lots.forEach((lot) => {
        const qty = Number(lot.quantity) || 0;
        const resPrice = Number(lot.reserve_price) || 0;
        const bid = Number(lot.current_lowest_bid);
        totalReserve += resPrice * qty;
        if (auction.status !== 'cancelled' && Number.isFinite(bid) && bid > 0 && bid <= resPrice) {
          totalCommittedSpend += bid * qty;
          totalSavings += (resPrice - bid) * qty;
        }
      });
      const savingsPercent = totalReserve > 0 ? ((totalSavings / totalReserve) * 100).toFixed(1) : '0.0';

      const baseUrl = process.env.APP_BASE_URL || 'http://localhost:3000';
      // Logged-in customer does not need a bearer token; session is authoritative.
      const observerUrl = `${baseUrl}/observer/${encodeURIComponent(auction.id)}`;

      res.json({
        auction: {
          ...auction,
          totalReserve,
          totalCommittedSpend,
          totalSavings,
          savingsPercent,
          observerUrl,
        },
        lots,
        bids,
        invitedVendors,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 0.3 Download Official Settlement PDF for Corporate Buyer
  router.get('/customer/auctions/:id/pdf', async (req, res) => {
    try {
      const orgId = (req as any).customerOrgId;
      if (!orgId) return res.status(401).json({ error: 'Customer session required.' });

      const auction = db.prepare(`
        SELECT a.*, o.name as company_name, o.gstin 
        FROM auctions a 
        LEFT JOIN organizations o ON a.customer_org_id = o.id 
        WHERE a.id = ? AND a.customer_org_id = ?
      `).get(req.params.id, orgId) as any;

      if (!auction) {
        return res.status(404).json({ error: 'Auction not found or unauthorized for this corporate organization.' });
      }

      // Match the public buyer/observer PDF completion gate.
      if ((auction.status === 'live' || auction.status === 'extended') &&
          Date.now() >= parseUtcTimestamp(auction.current_end).getTime()) {
        closeExpiredAuction(db, auction.id);
        auction.status = 'ended';
      }
      if (auction.status !== 'ended') {
        return res.status(400).json({
          error: 'Settlement PDF is available only after the auction has concluded.',
        });
      }

      const pdfPath = await generateAuctionSettlementPdfFromDb(db, auction);
      res.download(pdfPath, `Settlement-Report-${auction.id}.pdf`);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add a new delivery facility for the organization
  router.post('/customer/facilities', (req, res) => {
    try {
      const org_id = requireSessionOrgId(req, res);
      if (!org_id) return;
      const { facility_name, city, state, address } = req.body;
      if (!facility_name || !city || !state) {
        return res.status(400).json({ error: 'Facility name, city, and state are required.' });
      }

      const clean = [facility_name, city, state, address || ''].map((value: any) => String(value).trim());
      const existing = db.prepare(`SELECT * FROM organization_facilities
        WHERE org_id = ? AND LOWER(TRIM(facility_name)) = LOWER(?)
        AND LOWER(TRIM(city)) = LOWER(?) AND LOWER(TRIM(state)) = LOWER(?)
        AND LOWER(TRIM(COALESCE(address, ''))) = LOWER(?)`)
        .get(org_id, ...clean) as any;
      if (existing) return res.json({ success: true, duplicate: true, facility: existing });
      const id = `fac_${Date.now()}_${Math.random().toString(36).slice(2,8)}`;
      db.prepare(`INSERT INTO organization_facilities (id, org_id, facility_name, city, state, address)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .run(id, org_id, clean[0], clean[1], clean[2], clean[3] || null);
      res.json({ success: true, facility: { id, facility_name: clean[0], city: clean[1], state: clean[2], address: clean[3] } });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Update an existing delivery facility
  router.put('/customer/facilities/:id', (req, res) => {
    try {
      const org_id = requireSessionOrgId(req, res);
      if (!org_id) return;
      const { facility_name, city, state, address } = req.body;
      if (!facility_name || !city || !state) {
        return res.status(400).json({ error: 'Facility name, city, and state are required.' });
      }

      const clean = [facility_name, city, state, address || ''].map((value: any) => String(value).trim());
      const duplicate = db.prepare(`SELECT id FROM organization_facilities
        WHERE org_id = ? AND id <> ? AND LOWER(TRIM(facility_name)) = LOWER(?)
        AND LOWER(TRIM(city)) = LOWER(?) AND LOWER(TRIM(state)) = LOWER(?)
        AND LOWER(TRIM(COALESCE(address, ''))) = LOWER(?)`)
        .get(org_id, req.params.id, ...clean);
      if (duplicate) return res.status(409).json({ error: 'An identical facility already exists for your organization.' });
      const result = db.prepare(`UPDATE organization_facilities
        SET facility_name = ?, city = ?, state = ?, address = ?
        WHERE id = ? AND org_id = ?`)
        .run(clean[0], clean[1], clean[2], clean[3] || null, req.params.id, org_id);

      if (result.changes === 0) {
        return res.status(404).json({ error: 'Facility not found or unauthorized.' });
      }

      res.json({ success: true, message: 'Facility updated successfully.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Delete a delivery facility
  router.delete('/customer/facilities/:id', (req, res) => {
    try {
      const org_id = requireSessionOrgId(req, res);
      if (!org_id) return;
      const result = db.prepare(`
        DELETE FROM organization_facilities 
        WHERE id = ? AND org_id = ?
      `).run(req.params.id, org_id);

      if (result.changes === 0) {
        return res.status(404).json({ error: 'Facility not found or unauthorized.' });
      }

      res.json({ success: true, message: 'Facility removed successfully.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Add a vendor to company's vetted supplier pool (Unified Dual-Track Enterprise Onboarding)
  router.post('/customer/vendors', async (req, res) => {
    try {
      const org_id = requireSessionOrgId(req, res);
      if (!org_id) return;
      const { company_name, contact_person, email, phone, gstin, pan } = req.body;
      if (typeof company_name !== 'string' || !company_name.trim() || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ error: 'Company name and email are required.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      const { vendor, pendingInvite } = db.transaction(() =>
        upsertAndLinkVendor(db, {
          companyId: org_id,
          company_name,
          contact_person,
          email: cleanEmail,
          phone,
          gstin,
          pan,
        })
      )();

      const effectiveType = resolveOnboardingType(vendor);
      const inviteToken = pendingInvite?.token || vendor.onboarding_token || '';
      const inviteUrl = inviteToken ? buildVendorOnboardingUrl(effectiveType, inviteToken) : '';

      let emailResult: { success: boolean; error?: string } = { success: false };
      if (pendingInvite) {
        emailResult = await sendSupplierOnboardingInviteEmail(cleanEmail, vendor.company_name, inviteUrl, effectiveType);
      }

      res.json({
        success: true,
        vendorId: vendor.id,
        status: vendor.status,
        onboardingType: effectiveType,
        // Activation credentials belong to the supplier, not the buyer.
        emailSent: emailResult.success,
        emailError: emailResult.error || null,
        message: vendor.approval_revoked || vendor.status === 'blacklisted'
          ? 'Supplier is suspended; contact the operations desk.'
          : emailResult.success ? `Supplier "${vendor.company_name}" added. Registration invitation sent to ${cleanEmail}.`
          : pendingInvite ? 'Supplier added, but invitation email could not be delivered. Contact operations to resend.'
          : `Supplier "${vendor.company_name}" linked to your pool. Existing registration status was preserved.`,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Remove a vendor from company's vetted supplier pool
  router.delete('/customer/vendors/:id', (req, res) => {
    try {
      const org_id = requireSessionOrgId(req, res);
      if (!org_id) return;
      const result = db.prepare(`
        DELETE FROM company_vendors 
        WHERE company_id = ? AND vendor_id = ?
      `).run(org_id, req.params.id);

      if (result.changes === 0) {
        return res.status(404).json({ error: 'Vendor is not in your corporate pool.' });
      }

      res.json({ success: true, message: 'Vendor removed from corporate pool.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Customer: List submitted tender amendments
  router.get('/customer/amendments', (req, res) => {
    try {
      const orgId = (req as any).customerOrgId;
      if (!orgId) return res.status(401).json({ error: 'Customer session required.' });

      const amendments = db.prepare(`
        SELECT ta.*, a.title as auction_title, a.status as auction_status,
               a.scheduled_start, a.duration_minutes, a.delivery_location
        FROM tender_amendments ta
        JOIN auctions a ON ta.auction_id = a.id
        WHERE ta.customer_org_id = ?
        ORDER BY ta.created_at DESC
      `).all(orgId).map((a: any) => ({
        ...a,
        details: safeJsonParse(a.details_json, {})
      }));

      res.json({ amendments });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Customer: Submit a Tender Amendment Request
  router.post('/customer/auctions/:id/amendments', (req, res) => {
    try {
      const orgId = (req as any).customerOrgId;
      if (!orgId) return res.status(401).json({ error: 'Customer session required.' });

      const auctionId = req.params.id;
      const auction = db.prepare('SELECT * FROM auctions WHERE id = ? AND customer_org_id = ?').get(auctionId, orgId) as any;
      if (!auction) {
        return res.status(404).json({ error: 'Auction not found or unauthorized for this company.' });
      }
      if (!canAmendAuction(req,auctionId)) return res.status(403).json({error:'Only the responsible buyer may request an amendment.'});

      if (auction.status === 'live' || auction.status === 'extended') {
        return res.status(400).json({
          error: 'Cannot amend tender parameters while auction is actively LIVE. Lots, reserve ceilings, and rules are locked to protect live bidding.',
        });
      }

      if (auction.status === 'ended' || auction.status === 'cancelled') {
        return res.status(400).json({ error: 'Cannot amend a concluded or cancelled auction.' });
      }

      if (parseUtcTimestamp(auction.scheduled_start).getTime() <= Date.now()) return res.status(409).json({error:'Auction has reached its scheduled start; amendments are locked.'});
      const { amendment_type, details, reason } = req.body;
      if (!['reschedule','quantity_ceiling','delivery_terms','comprehensive','general'].includes(amendment_type) || !hasAmendmentChanges(amendment_type, details) || typeof reason !== 'string' || !reason.trim()) {
        return res.status(400).json({ error: 'Amendment category, specifications, and business justification are required.' });
      }

      const id = `amd_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      db.prepare(`
        INSERT INTO tender_amendments (id, auction_id, customer_org_id, amendment_type, details_json, reason, status)
        VALUES (?, ?, ?, ?, ?, ?, 'pending_review')
      `).run(id, auctionId, orgId, amendment_type, JSON.stringify(details), reason.trim());

      createNotification(db, io || null, {
        recipient_role: 'admin',
        title: `New Tender Amendment Request: ${auctionId}`,
        message: `Corporate buyer requested an amendment (${amendment_type}) for auction ${auction.title || auctionId}.`,
        type: 'amendment_request',
        reference_id: auctionId,
        target_url: '/admin/auctions',
      });

      res.status(201).json({
        success: true,
        amendmentId: id,
        message: 'Tender amendment request submitted to NexTrade Operations Desk.'
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: List all pending and historical tender amendments
  router.get('/admin/amendments', (_req, res) => {
    try {
      const amendments = db.prepare(`
        SELECT ta.*, a.title as auction_title, a.status as auction_status,
               a.scheduled_start as current_scheduled_start, a.duration_minutes as current_duration,
               a.delivery_location as current_delivery_location,
               o.name as customer_org_name
        FROM tender_amendments ta
        JOIN auctions a ON ta.auction_id = a.id
        JOIN organizations o ON ta.customer_org_id = o.id
        ORDER BY ta.created_at DESC
      `).all().map((a: any) => ({
        ...a,
        details: safeJsonParse(a.details_json, {})
      }));

      res.json({ amendments });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Approve and Auto-Apply Tender Amendment to DB
  router.post('/admin/amendments/:id/approve', (req, res) => {
    try {
      const amd = db.prepare('SELECT * FROM tender_amendments WHERE id = ?').get(req.params.id) as any;
      if (!amd) return res.status(404).json({ error: 'Amendment request not found.' });
      if (amd.status !== 'pending_review') {
        return res.status(400).json({ error: `Amendment has already been ${amd.status}.` });
      }

      const auction = db.prepare('SELECT * FROM auctions WHERE id = ?').get(amd.auction_id) as any;
      if (!auction) {
        return res.status(404).json({ error: 'Linked auction no longer exists.' });
      }

      const currentEnd = parseUtcTimestamp(auction.current_end);
      if ((auction.status === 'live' || auction.status === 'extended') && currentEnd && currentEnd <= new Date()) {
        closeExpiredAuction(db, auction.id);
        auction.status = 'ended';
      }

      if (auction.status === 'ended' || auction.status === 'cancelled') {
        return res.status(400).json({ error: `Cannot approve amendment for an auction with status '${auction.status}'.` });
      }
      if (auction.status === 'live' || auction.status === 'extended') {
        return res.status(400).json({
          error: 'Cannot approve and mutate tender parameters while the auction is actively LIVE or EXTENDED.',
        });
      }

      if (parseUtcTimestamp(auction.scheduled_start).getTime() <= Date.now()) return res.status(409).json({error:'Auction has reached its scheduled start; amendments are locked.'});
      const details = safeJsonParse<any>(amd.details_json, {});
      const notes = req.body.admin_notes || 'Approved by NexTrade Operations Desk';

      if (!hasAmendmentChanges(amd.amendment_type, details)) return res.status(400).json({error:'Unsupported amendment type.'});
      const applyTx = db.transaction(() => {
        if (amd.amendment_type === 'reschedule' || amd.amendment_type === 'comprehensive') {
          if (details.new_scheduled_start != null || details.duration_minutes != null) {
            const newStart = details.new_scheduled_start != null
              ? new Date(details.new_scheduled_start)
              : (parseUtcTimestamp(auction.scheduled_start) || new Date(auction.scheduled_start));
            if (isNaN(newStart.getTime())) {
              throw new InvalidAmendment('Invalid scheduled start date in amendment details.');
            }
            const requestedDuration = details.duration_minutes != null && details.duration_minutes !== ''
              ? Number(details.duration_minutes)
              : Number(auction.duration_minutes) || 60;
            if (!Number.isFinite(requestedDuration) || requestedDuration <= 0) {
              throw new InvalidAmendment('Amendment duration_minutes must be a positive number.');
            }
            const newEnd = new Date(newStart.getTime() + requestedDuration * 60 * 1000);
            const now = new Date();
            if (newEnd <= now) throw new InvalidAmendment('Rescheduled auction must end in the future.');
            const newStatus = newStart <= now ? 'live' : 'scheduled';

            db.prepare(`
              UPDATE auctions 
              SET scheduled_start = ?, scheduled_end = ?, current_end = ?, duration_minutes = ?, status = ?
              WHERE id = ?
            `).run(newStart.toISOString(), newEnd.toISOString(), newEnd.toISOString(), requestedDuration, newStatus, amd.auction_id);
            refreshActiveInvitations(db, amd.auction_id);
          }
        }

        if (amd.amendment_type === 'quantity_ceiling' || amd.amendment_type === 'comprehensive') {
          if (Array.isArray(details.lots) && details.lots.length > 0) {
            for (const lot of details.lots) {
              if (!lot?.id) throw new InvalidAmendment('Amendment lot ID is required.');
              if (!lot || typeof lot.id !== 'string' || !lot.id.trim()) throw new InvalidAmendment('A lot identifier is required for each lot change.');
              {
                const existingLot = db.prepare('SELECT * FROM lots WHERE id = ? AND auction_id = ?').get(lot.id, amd.auction_id) as any;
                if (!existingLot) throw new InvalidAmendment('Amendment lot no longer exists in this auction.');
                const qty = lot.quantity != null && lot.quantity !== '' ? Number(lot.quantity) : null;
                const reserve = lot.reserve_price != null && lot.reserve_price !== '' ? Number(lot.reserve_price) : null;
                const dec = lot.bid_decrement != null && lot.bid_decrement !== '' ? Number(lot.bid_decrement) : null;
                if ((qty !== null && (!Number.isFinite(qty) || qty <= 0)) ||
                    (reserve !== null && (!Number.isFinite(reserve) || reserve <= 0)) ||
                    (dec !== null && (!Number.isFinite(dec) || dec <= 0))) {
                  throw new InvalidAmendment('Lot amendment quantity, reserve_price, and bid_decrement must be positive numbers.');
                }
                if (qty === null && reserve === null && dec === null) throw new InvalidAmendment('Lot amendment contains no change.');
                if (reserve !== null && reserve > Number(existingLot.start_price)) throw new InvalidAmendment('Reserve cannot exceed the starting price.');
                db.prepare(`
                  UPDATE lots 
                  SET quantity = COALESCE(?, quantity),
                      reserve_price = COALESCE(?, reserve_price),
                      bid_decrement = COALESCE(?, bid_decrement)
                  WHERE id = ? AND auction_id = ?
                `).run(qty, reserve, dec, lot.id, amd.auction_id);
              }
            }
          }
        }

        if (amd.amendment_type === 'delivery_terms' || amd.amendment_type === 'comprehensive') {
          if (details.delivery_location != null || details.special_instructions != null) {
            db.prepare(`
              UPDATE auctions 
              SET delivery_location = COALESCE(?, delivery_location),
                  special_instructions = COALESCE(?, special_instructions)
              WHERE id = ?
            `).run(details.delivery_location ?? null, details.special_instructions ?? null, amd.auction_id);
          }
        }

        db.prepare(`
          UPDATE tender_amendments 
          SET status = 'approved', admin_notes = ?, applied_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(notes, amd.id);
      });

      applyTx();

      createNotification(db, io || null, {
        recipient_role: 'customer',
        recipient_org_id: amd.customer_org_id,
        title: `Amendment Approved & Applied: ${amd.auction_id}`,
        message: `Your amendment request for tender ${amd.auction_id} was approved by NexTrade Desk and auto-applied to the schedule.`,
        type: 'amendment_decision',
        reference_id: amd.auction_id,
        target_url: '/customer/dashboard?tab=amendments',
      });

      res.json({ success: true, message: 'Amendment approved and auto-applied to auction records.' });
    } catch (err: any) {
      res.status(err instanceof InvalidAmendment ? 400 : 500).json({ error: err.message });
    }
  });

  // Admin: Reject Tender Amendment
  router.post('/admin/amendments/:id/reject', (req, res) => {
    try {
      const amd = db.prepare('SELECT * FROM tender_amendments WHERE id = ?').get(req.params.id) as any;
      if (!amd) return res.status(404).json({ error: 'Amendment request not found.' });
      if (amd.status !== 'pending_review') {
        return res.status(400).json({ error: `Amendment has already been ${amd.status}.` });
      }

      const notes = req.body.admin_notes || 'Declined per standard procurement terms.';
      db.prepare(`
        UPDATE tender_amendments 
        SET status = 'rejected', admin_notes = ?
        WHERE id = ?
      `).run(notes, amd.id);

      createNotification(db, io || null, {
        recipient_role: 'customer',
        recipient_org_id: amd.customer_org_id,
        title: `Amendment Declined: ${amd.auction_id}`,
        message: `Your amendment request for tender ${amd.auction_id} was declined: ${notes}`,
        type: 'amendment_decision',
        reference_id: amd.auction_id,
        target_url: '/customer/dashboard?tab=amendments',
      });

      res.json({ success: true, message: 'Amendment request rejected.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 1. Submit Customer Tender Request
  router.post('/customer/tender-requests', (req, res) => {
    const orgId = requireSessionOrgId(req, res);
    if (!orgId) return;

    const {
      company_name,
      contact_person,
      email,
      phone,
      title,
      category,
      target_date,
      duration_minutes,
      delivery_location,
      special_terms,
      payment_terms,
      delivery_timeline,
      compliance_requirements,
      special_instructions,
      lots,
      suggested_vendors,
    } = req.body;

    if (!contact_person || !email || !phone || !title) {
      return res.status(400).json({ error: 'Please provide all required organization and tender details.' });
    }

    if (!validAuctionLots(lots, true)) {
      return res.status(400).json({ error: 'Valid lot name, quantity, reserve, ceiling and decrement required.' });
    }
    if (!validTenderSchedule(target_date ?? new Date(Date.now() + 48 * 3600000).toISOString(), duration_minutes ?? 45)) {
      return res.status(400).json({error:'Invalid tender start date or duration.'});
    }

    try {
      const org = db.prepare('SELECT id, name, email, phone FROM organizations WHERE id = ?').get(orgId) as any;
      if (!org) {
        return res.status(404).json({ error: 'Corporate organization not found.' });
      }
      const effectiveCompanyName = String(org.name || 'Corporate Buyer').trim();

      // 2. Generate unique sequential tracking number: REQ-{CODE}-{SEQ}
      const rawCode = effectiveCompanyName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase() || 'BUYER';
      const existingReqs = db
        .prepare('SELECT request_number FROM tender_requests WHERE request_number LIKE ?')
        .all(`REQ-${rawCode}-%`) as { request_number: string }[];
      const seq = String(getNextSequenceSuffix(existingReqs.map((r) => r.request_number))).padStart(2, '0');
      const requestNumber = `REQ-${rawCode}-${seq}`;
      const requestId = `req_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

      db.prepare(`
        INSERT INTO tender_requests (
          id, request_number, customer_org_id, company_name, contact_person, 
          email, phone, title, category, target_date, duration_minutes, 
          delivery_location, special_terms, lots_json, suggested_vendors_json, status,
          payment_terms, delivery_timeline, compliance_requirements, special_instructions, instructions_explicit, created_by_user_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?)
      `).run(
        requestId,
        requestNumber,
        org.id,
        effectiveCompanyName,
        contact_person,
        org.email,
        org.phone || phone,
        title,
        category || 'Industrial Procurement',
        target_date || new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        duration_minutes ? Number(duration_minutes) : 45,
        delivery_location || 'Customer Facility',
        special_terms || 'Standard commercial settlement',
        JSON.stringify(lots),
        JSON.stringify(suggested_vendors || []),
        String(payment_terms || '').slice(0, 2000),
        String(delivery_timeline || '').slice(0, 2000),
        String(compliance_requirements || '').slice(0, 2000),
        special_instructions === undefined ? null : String(special_instructions ?? '').slice(0, 5000),
        Number(special_instructions !== undefined),
        (req as any).customerUser?.userId ?? null
      );

      createNotification(db, io || null, {
        recipient_role: 'admin',
        title: `New Tender Request: ${requestNumber}`,
        message: `${effectiveCompanyName} submitted tender specifications for "${title}" (${lots.length} lots).`,
        type: 'tender_request_new',
        reference_id: requestId,
        target_url: `/admin/auctions?reviewRequest=${requestId}`,
      });

      res.status(201).json({
        success: true,
        requestId,
        requestNumber,
        message: 'Tender request successfully submitted to NexTrade Procurement Desk.',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to submit tender request.' });
    }
  });

  // Customer: Direct Edit for Pending Tender Request (Request Phase)
  router.put('/customer/tender-requests/:id', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;

      const existing = db
        .prepare(`
          SELECT * FROM tender_requests 
          WHERE (id = ? OR request_number = ?) AND customer_org_id = ?
        `)
        .get(req.params.id, req.params.id, orgId) as any;

      if (!existing) {
        return res.status(404).json({ error: 'Tender request not found or unauthorized for your company.' });
      }
      if (!canEditTender(req,existing.created_by_user_id)) return res.status(403).json({error:'Only the responsible buyer may edit this tender.'});

      if (existing.status === 'approved' || existing.status === 'rejected') {
        return res.status(400).json({ error: `Cannot edit a tender request that is already '${existing.status}'.` });
      }

      const {
        title,
        category,
        target_date,
        duration_minutes,
        delivery_location,
        special_terms,
        payment_terms,
        delivery_timeline,
        compliance_requirements,
        special_instructions,
        lots,
        suggested_vendors,
      } = req.body;

      if (lots !== undefined && !validAuctionLots(lots, true)) return res.status(400).json({error:'Invalid lot specifications.'});
      if ((duration_minutes !== undefined || target_date !== undefined) &&
          !validTenderSchedule(target_date === undefined ? (existing.target_date ?? new Date().toISOString()) : target_date,
            duration_minutes === undefined ? existing.duration_minutes : duration_minutes)) {
        return res.status(400).json({error:'Invalid tender start date or duration.'});
      }
      db.prepare(`
        UPDATE tender_requests 
        SET title = COALESCE(?, title),
            category = COALESCE(?, category),
            target_date = COALESCE(?, target_date),
            duration_minutes = COALESCE(?, duration_minutes),
            delivery_location = COALESCE(?, delivery_location),
            special_terms = COALESCE(?, special_terms),
            payment_terms = COALESCE(?, payment_terms),
            delivery_timeline = COALESCE(?, delivery_timeline),
            compliance_requirements = COALESCE(?, compliance_requirements),
            special_instructions = COALESCE(?, special_instructions),
            instructions_explicit = MAX(instructions_explicit, ?),
            lots_json = COALESCE(?, lots_json),
            suggested_vendors_json = COALESCE(?, suggested_vendors_json),
            admin_revised = 0,
            customer_approved = 0,
            customer_approved_at = NULL
        WHERE id = ?
      `).run(
        title || null,
        optionalTextUpdate(category),
        target_date || null,
        duration_minutes ? Number(duration_minutes) : null,
        optionalTextUpdate(delivery_location),
        optionalTextUpdate(special_terms),
        optionalTextUpdate(payment_terms),
        optionalTextUpdate(delivery_timeline),
        optionalTextUpdate(compliance_requirements),
        optionalTextUpdate(special_instructions),
        Number(special_instructions !== undefined),
        lots ? JSON.stringify(lots) : null,
        suggested_vendors ? JSON.stringify(suggested_vendors) : null,
        existing.id
      );

      createNotification(db, io || null, {
        recipient_role: 'admin',
        title: `Tender Request Updated by Buyer: ${existing.request_number}`,
        message: `${existing.company_name} updated specifications for "${title || existing.title}".`,
        type: 'tender_request_revised',
        reference_id: existing.id,
        target_url: `/admin/auctions?reviewRequest=${existing.id}`,
      });

      res.json({ success: true, message: 'Tender request updated successfully and desk notified.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Retrieve Specific Tender Request (Strictly Scoped to Authenticated Customer Organization)
  router.get('/customer/tender-requests/:id', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;

      const request = db
        .prepare(`
          SELECT tr.*, o.name as org_registered_name, a.title as converted_auction_title 
          FROM tender_requests tr 
          LEFT JOIN organizations o ON tr.customer_org_id = o.id 
          LEFT JOIN auctions a ON tr.converted_auction_id = a.id 
          WHERE (tr.id = ? OR tr.request_number = ?) AND tr.customer_org_id = ?
        `)
        .get(req.params.id, req.params.id, orgId) as any;

      if (!request) {
        return res.status(404).json({ error: 'Tender request not found or unauthorized for your company.' });
      }

      request.lots = safeJsonParse(request.lots_json, []);
      request.suggested_vendors = safeJsonParse(request.suggested_vendors_json, []);

      res.json({ request: {...request,can_modify:canEditTender(req,request.created_by_user_id)} });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Admin: List All Tender Requests
  router.get('/admin/tender-requests', (req, res) => {
    try {
      const status = req.query.status as string;
      let query = 'SELECT * FROM tender_requests';
      const params: any[] = [];

      if (status) {
        query += ' WHERE status = ?';
        params.push(status);
      }

      query += ' ORDER BY created_at DESC';
      const requests = db.prepare(query).all(...params) as any[];

      const parsed = requests.map((r) => ({
        ...r,
        lots: safeJsonParse(r.lots_json, []),
        suggested_vendors: safeJsonParse(r.suggested_vendors_json, []),
      }));

      res.json({ requests: parsed });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3b. Admin: Retrieve Specific Tender Request by ID or Request Number
  router.get('/admin/tender-requests/:id', (req, res) => {
    try {
      const request = db
        .prepare(`
          SELECT tr.*, o.name as org_registered_name, a.title as converted_auction_title 
          FROM tender_requests tr 
          LEFT JOIN organizations o ON tr.customer_org_id = o.id 
          LEFT JOIN auctions a ON tr.converted_auction_id = a.id 
          WHERE tr.id = ? OR tr.request_number = ?
        `)
        .get(req.params.id, req.params.id) as any;

      if (!request) {
        return res.status(404).json({ error: 'Tender request not found.' });
      }

      request.lots = safeJsonParse(request.lots_json, []);
      request.suggested_vendors = safeJsonParse(request.suggested_vendors_json, []);

      res.json({ request });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Update / Edit Tender Request Details before approval
  router.put('/admin/tender-requests/:id', (req, res) => {
    try {
      const {
        title,
        category,
        target_date,
        duration_minutes,
        delivery_location,
        special_terms,
        payment_terms,
        delivery_timeline,
        compliance_requirements,
        special_instructions,
        lots,
        suggested_vendors,
      } = req.body;

      const existing = db.prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?').get(req.params.id, req.params.id) as any;
      if (!existing) return res.status(404).json({ error: 'Tender request not found.' });
      if (existing.status === 'approved' || existing.converted_auction_id || existing.status === 'rejected') {
        return res.status(400).json({ error: `Cannot modify a tender request that is already '${existing.status}'.` });
      }

      if (lots !== undefined && !validAuctionLots(lots, true)) return res.status(400).json({error:'Invalid lot specifications.'});
      if ((duration_minutes !== undefined || target_date !== undefined) &&
          !validTenderSchedule(target_date === undefined ? (existing.target_date ?? new Date().toISOString()) : target_date,
            duration_minutes === undefined ? existing.duration_minutes : duration_minutes)) {
        return res.status(400).json({error:'Invalid tender start date or duration.'});
      }
      db.prepare(`
        UPDATE tender_requests 
        SET title = COALESCE(?, title),
            category = COALESCE(?, category),
            target_date = COALESCE(?, target_date),
            duration_minutes = COALESCE(?, duration_minutes),
            delivery_location = COALESCE(?, delivery_location),
            special_terms = COALESCE(?, special_terms),
            payment_terms = COALESCE(?, payment_terms),
            delivery_timeline = COALESCE(?, delivery_timeline),
            compliance_requirements = COALESCE(?, compliance_requirements),
            special_instructions = COALESCE(?, special_instructions),
            instructions_explicit = MAX(instructions_explicit, ?),
            lots_json = COALESCE(?, lots_json),
            suggested_vendors_json = COALESCE(?, suggested_vendors_json),
            admin_revised = 1,
            admin_revised_at = CURRENT_TIMESTAMP,
            customer_approved = 0,
            customer_approved_at = NULL
        WHERE id = ?
      `).run(
        title || null,
        optionalTextUpdate(category),
        target_date || null,
        duration_minutes ? Number(duration_minutes) : null,
        optionalTextUpdate(delivery_location),
        optionalTextUpdate(special_terms),
        optionalTextUpdate(payment_terms),
        optionalTextUpdate(delivery_timeline),
        optionalTextUpdate(compliance_requirements),
        optionalTextUpdate(special_instructions),
        Number(special_instructions !== undefined),
        lots ? JSON.stringify(lots) : null,
        suggested_vendors ? JSON.stringify(suggested_vendors) : null,
        existing.id
      );

      createNotification(db, io || null, {
        recipient_role: 'customer',
        recipient_org_id: existing.customer_org_id,
        title: `Tender Specifications Revised: ${existing.request_number}`,
        message: `NexTrade Operations Desk revised specifications for "${title || existing.title}". Please inspect and sign off.`,
        type: 'tender_request_revised',
        reference_id: existing.id,
        target_url: `/customer/dashboard?inspectRequest=${existing.id}`,
      });

      res.json({ success: true, message: 'Tender request details updated and transmitted to Corporate Buyer for review.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Customer: Sign off & Approve Tender Specifications
  router.post('/customer/tender-requests/:id/approve-specs', (req, res) => {
    try {
      const orgId = requireSessionOrgId(req, res);
      if (!orgId) return;

      const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as any;
      const request = db
        .prepare(`
          SELECT * FROM tender_requests 
          WHERE (id = ? OR request_number = ?) AND customer_org_id = ?
        `)
        .get(req.params.id, req.params.id, orgId) as any;

      if (!request) {
        return res.status(404).json({ error: 'Tender request not found or unauthorized for your company.' });
      }
      if (!canEditTender(req,request.created_by_user_id)) return res.status(403).json({error:'Only the responsible buyer may approve this tender.'});

      if (request.status === 'approved' || request.status === 'rejected') {
        return res.status(400).json({ error: `Cannot sign off on a request with status '${request.status}'.` });
      }

      if (!validAuctionLots(safeJsonParse(request.lots_json, []), true)) return res.status(400).json({error:'Cannot approve invalid lot specifications.'});
      db.prepare(`
        UPDATE tender_requests 
        SET customer_approved = 1,
             customer_approved_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(request.id);

      createNotification(db, io || null, {
        recipient_role: 'admin',
        title: `Tender Specs Approved: ${request.request_number}`,
        message: `${org?.name || 'Corporate Buyer'} approved & signed off on specifications for "${request.title}". Authorized to launch live reverse auction.`,
        type: 'tender_request_approved',
        reference_id: request.id,
        target_url: `/admin/auctions?reviewRequest=${request.id}`,
      });

      res.json({
        success: true,
        message: 'Tender specifications approved and signed off. NexTrade Operations Desk has been notified to launch the live auction room.'
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Reject / Decline a Tender Request
  router.post('/admin/tender-requests/:id/reject', (req, res) => {
    try {
      const { reason } = req.body;
      const existing = db.prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?').get(req.params.id, req.params.id) as any;
      if (!existing) return res.status(404).json({ error: 'Tender request not found.' });
      if (existing.status === 'approved' || existing.converted_auction_id) {
        return res.status(400).json({ error: 'Cannot reject a tender request that has already been converted to an auction.' });
      }

      db.prepare(`
        UPDATE tender_requests 
        SET status = 'rejected',
            rejection_reason = ?,
            customer_approved = 0
        WHERE id = ?
      `).run(reason || 'Declined by NexTrade Operations Desk.', existing.id);

      createNotification(db, io || null, {
        recipient_role: 'customer',
        recipient_org_id: existing.customer_org_id,
        title: `Tender Request Declined: ${existing.request_number}`,
        message: `NexTrade Desk declined request for "${existing.title}": ${reason || 'Declined by desk.'}`,
        type: 'tender_request_rejected',
        reference_id: existing.id,
        target_url: `/customer/dashboard?inspectRequest=${existing.id}`,
      });

      if (io) io.emit('requests_updated');
      res.json({ success: true, message: 'Tender request declined.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin: Delete / Remove a Tender Request (De-cluttering)
  router.delete('/admin/tender-requests/:id', (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?').get(req.params.id, req.params.id) as any;
      if (!existing) return res.status(404).json({ error: 'Tender request not found.' });

      db.prepare('DELETE FROM tender_requests WHERE id = ?').run(existing.id);

      if (io) io.emit('requests_updated');
      res.json({ success: true, message: 'Tender request permanently removed from database.' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Admin: Convert Tender Request Directly into an Active/Scheduled Auction
  router.post('/admin/tender-requests/:id/convert', (req, res) => {
    try {
      const request = db
        .prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?')
        .get(req.params.id, req.params.id) as any;

      if (!request) return res.status(404).json({ error: 'Tender request not found.' });
      if (request.status === 'rejected') {
        return res.status(400).json({ error: 'Cannot convert a rejected tender request.' });
      }
      if (Number(request.customer_approved) !== 1) {
        return res.status(409).json({ error: 'The corporate buyer must approve the tender specifications before conversion.' });
      }
      if (request.status === 'approved' || request.converted_auction_id) {
        return res.status(400).json({
          error: `This request is already converted to auction ${request.converted_auction_id || request.id}.`,
        });
      }

      const lots = safeJsonParse<any[]>(request.lots_json, []);
      if (!Array.isArray(lots) || lots.length === 0) {
        return res.status(400).json({ error: 'Tender request has no valid lots to convert.' });
      }

      if (!validAuctionLots(lots, true)) return res.status(400).json({error:'Invalid lot specifications: ceiling must be at least reserve.'});

      const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(request.customer_org_id) as any;
      if (!org) {
        return res.status(404).json({ error: 'Linked corporate organization does not exist.' });
      }
      const orgCode = (org.name || request.company_name || 'CORP')
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(0, 10) || 'CORP';

      const baseUrl = (process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
      const now = new Date();
      const scheduledStart = request.target_date ? new Date(request.target_date) : now;
      if (isNaN(scheduledStart.getTime())) {
        return res.status(400).json({ error: 'Tender request has an invalid target_date.' });
      }
      const durationMins = Number(request.duration_minutes) > 0 ? Number(request.duration_minutes) : 45;
      const scheduledEnd = new Date(scheduledStart.getTime() + durationMins * 60 * 1000);
      if (!Number.isFinite(scheduledEnd.getTime()) || scheduledEnd <= now) return res.status(400).json({error:'Auction end must be in the future; revise the tender schedule.'});
      const status = scheduledStart <= now ? 'live' : 'scheduled';

      const convertTx = db.transaction(() => {
        const existingAuctionIds = db
          .prepare('SELECT id FROM auctions WHERE id LIKE ?')
          .all(`NTA-${orgCode}-%`) as { id: string }[];
        const nextSeq = getNextSequenceSuffix(existingAuctionIds.map((r) => r.id));
        const auctionId = `NTA-${orgCode}-${String(nextSeq).padStart(2, '0')}`;

        // Insert auction with complete enterprise commercial fields
        db.prepare(`
          INSERT INTO auctions (
            id, title, customer_org_id, scheduled_start, scheduled_end, 
            duration_minutes, anti_sniping_minutes, extension_step_minutes, 
            max_buffer_minutes, current_end, status, category, delivery_location, 
            special_instructions, payment_terms, delivery_timeline, compliance_requirements
          )
          VALUES (?, ?, ?, ?, ?, ?, 2, 3, 30, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          auctionId,
          request.title,
          request.customer_org_id,
          scheduledStart.toISOString(),
          scheduledEnd.toISOString(),
          durationMins,
          scheduledEnd.toISOString(),
          status,
          request.category ?? 'Industrial Procurement',
          request.delivery_location ?? 'Corporate Facility',
          request.instructions_explicit ? request.special_instructions :
            (request.special_instructions || request.special_terms || 'Standard Procurement Settlement'),
          request.payment_terms || null,
          request.delivery_timeline || null,
          request.compliance_requirements || null
        );

        // Insert lots
        lots.forEach((lot: any, idx: number) => {
          const lotId = `lot_${auctionId.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${idx + 1}`;
          const reservePrice = Number(lot.reserve_price);
          const bidDecrement = Number(lot.bid_decrement) > 0 ? Number(lot.bid_decrement) : 5;
          const startPrice = Number(lot.start_price) > 0 ? Number(lot.start_price) : reservePrice;

          db.prepare(`
            INSERT INTO lots (
              id, auction_id, lot_number, product_name, category, quantity, 
              uom, start_price, reserve_price, bid_decrement, status, specifications
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
          `).run(
            lotId,
            auctionId,
            idx + 1,
            lot.product_name,
            lot.category || request.category || 'General',
            Number(lot.quantity),
            lot.uom || 'Nos',
            startPrice,
            reservePrice,
            bidDecrement,
            String(lot.specifications || '').slice(0, 10000) || null
          );
        });

        // Generate Customer Observer Token
        const { token: observerToken } = issueAuctionInvitation(db, auctionId, 'customer_observer', null);

        // Process and register all pre-approved and custom vendors from the intake wizard
        const suggestedVendors = safeJsonParse(request.suggested_vendors_json, []);
        const pendingOnboarding =
          Array.isArray(suggestedVendors) && suggestedVendors.length > 0
            ? processAuctionVendors(db, auctionId, request.customer_org_id, suggestedVendors)
            : [];

        // Atomically mark tender request approved only if still pending
        const reqUpdate = db.prepare(`
          UPDATE tender_requests 
          SET status = 'approved', converted_auction_id = ? 
          WHERE id = ? AND status NOT IN ('approved', 'rejected') AND converted_auction_id IS NULL
        `).run(auctionId, request.id);

        if (reqUpdate.changes === 0) {
          throw new Error('Tender request state changed concurrently and could not be converted.');
        }

        const observerUrl = buildAccessUrl(baseUrl, auctionId, observerToken, 'customer_observer');
        const vendorInvites = db.prepare(`
          SELECT ai.token, v.company_name, v.email, v.phone, v.status, (v.password_hash IS NOT NULL AND v.password_hash != '') AS has_pin
          FROM auction_invites ai 
          JOIN vendors v ON ai.vendor_id = v.id 
          WHERE ai.auction_id = ? AND ai.role = 'vendor' AND ai.is_revoked = 0
        `).all(auctionId).map((v: any) => ({
          ...v,
          magicUrl: buildAccessUrl(baseUrl, auctionId, v.token, 'vendor')
        }));

        return { auctionId, observerUrl, vendorInvites, pendingOnboarding };
      });

      const { auctionId, observerUrl, vendorInvites, pendingOnboarding } = convertTx();

      createNotification(db, io || null, {
        recipient_role: 'customer',
        recipient_org_id: request.customer_org_id,
        title: `Reverse Auction Room Generated: ${auctionId}`,
        message: `Tender "${request.title}" converted into auction ${auctionId}. Your Executive Observer screen and supplier invites are active.`,
        type: 'auction_live',
        reference_id: auctionId,
        target_url: `/customer/dashboard?auctionId=${auctionId}`,
      });

      if (pendingOnboarding.length > 0) {
        dispatchVendorOnboardingEmails(pendingOnboarding).catch((err) =>
          console.error('Error dispatching supplier onboarding invites on tender conversion:', err)
        );
      }

      // Automatically dispatch live auction invitations to all assigned suppliers
      for (const vi of vendorInvites) {
        if (vi.email && !isPlaceholderVendorEmail(vi.email) && vi.status === 'approved' && vi.has_pin) {
          sendAuctionInvitationEmail(
            vi.email,
            vi.company_name,
            auctionId,
            request.title,
            scheduledStart.toISOString(),
            vi.magicUrl
          ).catch((err) => console.error(`Error emailing converted supplier ${vi.email}:`, err));
        }
      }

      res.json({
        success: true,
        auctionId,
        observerUrl,
        vendorInvites: vendorInvites.map(({has_pin, ...invite}: any) => invite),
        message: `Tender request converted to auction ${auctionId} with ${vendorInvites.length} supplier invites generated.`,
      });
    } catch (err: any) {
      res.status(err instanceof SupplierSuspendedError ? 409 : 500).json({ error: err.message || 'Failed to convert tender request.' });
    }
  });

  return router;
}
