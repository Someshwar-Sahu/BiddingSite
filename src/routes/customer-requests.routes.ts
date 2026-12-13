import { allocateAuctionReference } from '../auction-reference.js';
import { advanceProcurementQuotation, linkQuotationObligation, quotationCreationRequest, QuotationError } from '../billing/quotations.js';
import { canManageProcurement, recordAssignment, requireEligibleAssignee, responsibleRecipient } from '../responsibility.js';
import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import Database from 'better-sqlite3';
import { generateMagicToken, buildAccessUrl } from '../magic-link.js';
import { validAuctionLots, validSubmittedTenderLots, isTerminalAuction } from '../auction-validation.js';
import { specificationPatch, tenderSchedule, tenderWorkflow, TenderWorkflowError } from '../tender-specifications.js';
import { registerAmendmentRoutes } from './amendments.routes.js';
import { issueAuctionInvitation, refreshActiveInvitations } from '../auction-invitations.js';
import {mayUseOperationalInvitations} from '../billing/auction-finance.js';
import { processAuctionVendors, SupplierSuspendedError } from './admin-auctions.routes.js';
import { generateAuctionSettlementPdfFromDb } from '../report-generator.js';
import { requireCustomerAuth, requireAdminAuth,validateSession } from '../auth.js';
import { requireCompanyFee } from './fee-agreements.routes.js';
import { revokeEmployeeAccess } from '../employee-access.js';
import { ProvisioningError } from '../customer-provisioning.js';
import { parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';
import { Server as SocketIOServer } from 'socket.io';
import { createNotification,persistNotification,publishNotification } from '../notifications.js';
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

  router.use('/customer', custAuth, requireCompanyFee(db));
  router.use('/admin', adminAuth);

  const currentBuyer=(req:any)=>validateSession(db,req.customerUser?.sessionId,'customer');
  const canEditTender=(req:any,responsibleId:string|null)=>canManageProcurement(req.customerUser,responsibleId);
  const canAmendAuction = (req:any,auctionId:string) => {
    const auction=db.prepare('SELECT responsible_user_id FROM auctions WHERE id=? AND customer_org_id=?')
      .get(auctionId,req.customerOrgId) as {responsible_user_id:string|null}|undefined;
    return !!auction && canManageProcurement(currentBuyer(req)??undefined,auction.responsible_user_id);
  };

  const isAuthorizedToRequestAmendment=(req:any,auction:{responsible_user_id:string|null})=>
    canManageProcurement(req.customerUser,auction.responsible_user_id);

  const byTenderId=db.prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?');
  const byBuyerTenderId=db.prepare('SELECT * FROM tender_requests WHERE (id = ? OR request_number = ?) AND customer_org_id = ?');
  function presentTender(request:any) {
    const {admin_reviewed_by,...fields}=request;
    return {...fields,lots:safeJsonParse(request.lots_json,[]),suggested_vendors:safeJsonParse(request.suggested_vendors_json,[]),
      workflow:tenderWorkflow(request)};
  }
  function requirePendingTender(request:any) {
    if (!request) throw new TenderWorkflowError('Tender request not found.',404);
    if (request.status!=='pending_review' || request.converted_auction_id)
      throw new TenderWorkflowError('This tender is no longer awaiting review.',409);
  }
  function requireTenderVersion(request:any,version:unknown) {
    if (typeof version!=='number' || !Number.isSafeInteger(version)) throw new TenderWorkflowError('Open the current tender revision before taking this action.',409);
    if (request.specification_version!==version) throw new TenderWorkflowError('The tender specifications changed. Reload and review the latest revision.',409);
  }
  function saveTenderRevision(existing:any,body:any) {
    const {changes,fields}=specificationPatch(existing,body);
    if (!fields.length) return false;
    const snapshotKeys=['title','category','target_date','duration_minutes','delivery_location','special_terms','payment_terms',
      'delivery_timeline','compliance_requirements','special_instructions','instructions_explicit','lots_json','suggested_vendors_json'];
    const snapshot=Object.fromEntries(snapshotKeys.map(key=>[key,existing[key]]));
    db.prepare(`INSERT INTO tender_specification_history
      (tender_id,specification_version,specification_json,buyer_approved_version,buyer_approved_at,admin_reviewed_version,admin_reviewed_at,admin_reviewed_by)
      VALUES (?,?,?,?,?,?,?,?)`).run(existing.id,existing.specification_version,JSON.stringify(snapshot),existing.buyer_approved_version,
      existing.customer_approved_at,existing.admin_reviewed_version,existing.admin_reviewed_at,existing.admin_reviewed_by);
    const assignments=Object.keys(changes).map(key=>`${key} = ?`).join(', ');
    db.prepare(`UPDATE tender_requests SET ${assignments},specification_version=specification_version+1,changed_specification_fields=?,
      customer_approved=0,customer_approved_at=NULL,buyer_approved_version=NULL,admin_reviewed_version=NULL,
      admin_reviewed_at=NULL,admin_reviewed_by=NULL WHERE id=?`).run(...Object.values(changes),JSON.stringify(fields),existing.id);
    return true;
  }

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
        SELECT a.*, employee.full_name AS responsible_name,
          (SELECT token FROM auction_invites WHERE auction_id = a.id AND role = 'customer_observer' AND is_revoked = 0 AND julianday(expires_at) > julianday('now') LIMIT 1) as observer_token
        FROM auctions a LEFT JOIN platform_users employee ON employee.id=a.responsible_user_id AND employee.organization_id=a.customer_org_id
        WHERE a.customer_org_id = ?
        ORDER BY a.created_at DESC
      `).all(org.id) as any[];

      let totalCommittedSpend = 0;
      let totalBaselineBudget = 0;
      let totalSavings = 0;

      const enrichedAuctions = auctions.map((auc) => {
        if (['live','extended'].includes(auc.status) && parseUtcTimestamp(auc.current_end).getTime() <= Date.now() &&
            closeExpiredAuction(db, auc.id)) {
          auc.status = 'ended';
        }
        if (!isTerminalAuction(auc.status) && !auc.observer_token) {
          const history = db.prepare("SELECT 1 FROM auction_invites WHERE auction_id=? AND role='customer_observer' LIMIT 1").get(auc.id);
          if (!history&&mayUseOperationalInvitations(db,auc.id)) auc.observer_token = issueAuctionInvitation(db, auc.id, 'customer_observer', null).token;
        }
        if (auc.status==='scheduled'&&!mayUseOperationalInvitations(db,auc.id)) auc.observer_token=null;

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
        SELECT t.*,employee.full_name AS responsible_name FROM tender_requests t
        LEFT JOIN platform_users employee ON employee.id=t.responsible_user_id AND employee.organization_id=t.customer_org_id
        WHERE t.customer_org_id = ? ORDER BY t.created_at DESC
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

      const amendmentCounts=db.prepare(`SELECT COUNT(*) AS total,
        COUNT(CASE WHEN status='pending_review' THEN 1 END) AS pending
        FROM tender_amendments WHERE customer_org_id=?`).get(org.id) as {total:number;pending:number};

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
          amendmentsCount: amendmentCounts.total,
          pendingAmendmentsCount: amendmentCounts.pending
        },
        manageCompanyDirectory: !(req as any).customerUser?.managedEmployee,
        activeAuctions: activeAuctions.map(a=>({...a,can_amend:isAuthorizedToRequestAmendment(req,a)})),
        concludedAuctions,
        tenderRequests: tenderRequests.map(({admin_reviewed_by,...r})=>({...r,workflow:tenderWorkflow(r),can_modify:canEditTender(req,r.responsible_user_id)})),
        facilities,
        vendorPool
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

  registerAmendmentRoutes(router,db,io,canAmendAuction);

  // 1. Submit Customer Tender Request
  router.post('/customer/tender-requests', (req, res) => {
    const orgId = requireSessionOrgId(req, res);
    if (!orgId) return;
    if (!req.body || typeof req.body!=='object' || Array.isArray(req.body))
      return res.status(400).json({error:'Provide the tender submission details.'});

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

    if (!contact_person || !email || !phone || typeof title!=='string' || !title.trim() || req.body.status!==undefined) {
      return res.status(400).json({ error: 'Please provide all required organization and tender details.' });
    }

    if (!validSubmittedTenderLots(lots)) {
      return res.status(400).json({ error: 'Valid lot name, quantity, reserve, ceiling and decrement required.' });
    }
    const schedule=tenderSchedule(target_date===undefined?new Date(Date.now()+48*3600000).toISOString():target_date,
      duration_minutes===undefined?45:duration_minutes);
    if (!schedule) {
      return res.status(400).json({error:'Invalid tender start date or duration.'});
    }

    try {
      const org = db.prepare('SELECT id, name, email, phone FROM organizations WHERE id = ?').get(orgId) as any;
      if (!org) {
        return res.status(404).json({ error: 'Corporate organization not found.' });
      }
      const effectiveCompanyName = String(org.name || 'Corporate Buyer').trim();

      const employeeId = (req as any).customerUser.userId as string;
      const {requestNumber,requestId,replayed,quotationNotices}=db.transaction(()=>{
        if (!currentBuyer(req)) throw new TenderWorkflowError('Your buyer session is no longer active.',401);
        const creation=quotationCreationRequest(db,employeeId,'tender',req.get('Idempotency-Key'),[org.id,req.body]);
        if (creation.existing) {
          const number=db.prepare('SELECT request_number FROM tender_requests WHERE id=? AND customer_org_id=?').pluck()
            .get(creation.existing,org.id);
          if (typeof number!=='string') throw new QuotationError('The previous submission is unavailable.');
          return {requestNumber:number,requestId:creation.existing,replayed:true,quotationNotices:[]};
        }
        // 2. Generate unique sequential tracking number: REQ-{CODE}-{SEQ}
        const rawCode = effectiveCompanyName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase() || 'BUYER';
        const existingReqs = db
          .prepare('SELECT request_number FROM tender_requests WHERE request_number LIKE ?')
          .all(`REQ-${rawCode}-%`) as { request_number: string }[];
        const seq = String(getNextSequenceSuffix(existingReqs.map((r) => r.request_number))).padStart(2, '0');
        const requestNumber = `REQ-${rawCode}-${seq}`;
        const requestId = `req_${randomUUID()}`;

        db.prepare(`
          INSERT INTO tender_requests (
            id, request_number, customer_org_id, company_name, contact_person,
            email, phone, title, category, target_date, duration_minutes,
            delivery_location, special_terms, lots_json, suggested_vendors_json, status,
            payment_terms, delivery_timeline, compliance_requirements, special_instructions, instructions_explicit, created_by_user_id,
            customer_approved,customer_approved_at,buyer_approved_version,responsible_user_id,responsibility_version
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP, 1, ?, 1)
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
          schedule.start.toISOString(),
          schedule.minutes,
          delivery_location || 'Customer Facility',
          special_terms || 'Standard commercial settlement',
          JSON.stringify(lots),
          JSON.stringify(suggested_vendors || []),
          String(payment_terms || '').slice(0, 2000),
          String(delivery_timeline || '').slice(0, 2000),
          String(compliance_requirements || '').slice(0, 2000),
          special_instructions === undefined ? null : String(special_instructions ?? '').slice(0, 5000),
          Number(special_instructions !== undefined),
          employeeId,employeeId
        );
        recordAssignment(db,{organizationId:org.id,kind:'tender',recordId:requestId,actorId:employeeId,employeeId,
          reason:'Responsibility established at buyer submission.'},null,1);
        const quotationNotices=advanceProcurementQuotation(db,org.id,requestId,null,employeeId);
        creation.record(requestId);
        return {requestNumber,requestId,replayed:false,quotationNotices};
      }).immediate();

      quotationNotices.forEach(notice=>publishNotification(io??null,notice));
      if (!replayed) createNotification(db, io || null, {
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
      res.status(err instanceof TenderWorkflowError||err instanceof QuotationError?err.status:500).json({ error: err.message || 'Failed to submit tender request.' });
    }
  });

// Customer: Direct Edit for Pending Tender Request (Request Phase)
  router.put('/customer/tender-requests/:id', (req, res) => {
    try {
      const orgId=requireSessionOrgId(req,res);
      if (!orgId) return;
      const {request,modified}=db.transaction(()=>{
        const current=byBuyerTenderId.get(req.params.id,req.params.id,orgId) as any;
        requirePendingTender(current);
        if (!canManageProcurement(currentBuyer(req)??undefined,current.responsible_user_id)) throw new TenderWorkflowError('Only the responsible buyer may edit this tender.',403);
        if (!req.body || typeof req.body!=='object' || Array.isArray(req.body))
          throw new TenderWorkflowError('Provide the tender changes.');
        if (req.body.specification_version!==undefined) requireTenderVersion(current,req.body.specification_version);
        const modified=saveTenderRevision(current,req.body);
        if (modified) db.prepare('UPDATE tender_requests SET admin_revised=0,admin_revised_at=NULL WHERE id=?').run(current.id);
        return {request:byTenderId.get(current.id,current.id) as any,modified};
      }).immediate();
      if (modified) createNotification(db,io||null,{
        recipient_role:'admin',title:`Tender Request Updated by Buyer: ${request.request_number}`,
        message:`${request.company_name} updated specifications for "${request.title}".`,
        type:'tender_request_revised',reference_id:request.id,target_url:`/admin/auctions?reviewRequest=${request.id}`,
      });
      res.json({success:true,request:presentTender(request),message:modified?'Tender revision saved. Review and approve the new specifications.':'Tender specifications are unchanged.'});
    } catch(err:any) {res.status(err instanceof TenderWorkflowError?err.status:500).json({error:err.message});}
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

      res.json({ request: {...presentTender(request),can_modify:canEditTender(req,request.responsible_user_id)} });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Admin: List All Tender Requests
  router.get('/admin/tender-requests', (req, res) => {
    try {
      const status = req.query.status as string;
      let query = `SELECT tr.*, EXISTS(SELECT 1 FROM billing_obligations b WHERE b.tender_id=tr.id) AS linked_billing
        FROM tender_requests tr WHERE NOT EXISTS (SELECT 1 FROM billing_tender_intake_archive a WHERE a.tender_id=tr.id)`;
      const params: any[] = [];

      if (status) {
        query += ' AND tr.status = ?';
        params.push(status);
      }

      query += ' ORDER BY created_at DESC';
      const requests = db.prepare(query).all(...params) as any[];

      const parsed = requests.map(presentTender);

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

      res.json({ request:presentTender(request) });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

// Admin: Save a specification revision without implicitly completing operational review.
  router.put('/admin/tender-requests/:id', (req, res) => {
    try {
      const {request,modified,notice}=db.transaction(()=>{
        const current=byTenderId.get(req.params.id,req.params.id) as any;
        requirePendingTender(current);
        requireTenderVersion(current,req.body?.specification_version);
        const modified=saveTenderRevision(current,req.body);
        if (modified) db.prepare('UPDATE tender_requests SET admin_revised=1,admin_revised_at=CURRENT_TIMESTAMP WHERE id=?').run(current.id);
        const request=byTenderId.get(current.id,current.id) as any;
        const notice=modified?persistNotification(db,{
        recipient_role:'customer',...responsibleRecipient(db,request.customer_org_id,'tender',request.id),
        title:`Tender Specifications Revised: ${request.request_number}`,
        message:`NexTrade Operations Desk revised specifications for "${request.title}". Review and approve the new revision.`,
        type:'tender_request_revised',reference_id:request.id,target_url:`/customer/dashboard?inspectRequest=${request.id}`,
        }):null;
        return {request,modified,notice};
      }).immediate();
      publishNotification(io??null,notice);
      res.json({success:true,request:presentTender(request),message:modified?'Revision saved. Renewed buyer approval is required.':'No material changes. Existing approvals are preserved.'});
    } catch(err:any) {res.status(err instanceof TenderWorkflowError?err.status:500).json({error:err.message});}
  });

  router.post('/admin/tender-requests/:id/review', (req,res)=>{
    try {
      const {request,notices}=db.transaction(()=>{
        const current=byTenderId.get(req.params.id,req.params.id) as any;
        requirePendingTender(current);
        requireTenderVersion(current,req.body?.specification_version);
        if (!validAuctionLots(safeJsonParse(current.lots_json,[]),true))
          throw new TenderWorkflowError('Cannot review invalid lot specifications.');
        if (!tenderSchedule(current.target_date,current.duration_minutes,true))
          throw new TenderWorkflowError('Set a valid auction start and duration before completing review.');
        if (!tenderWorkflow(current).admin_reviewed) {
          db.prepare(`UPDATE tender_requests SET admin_reviewed_version=specification_version,
            admin_reviewed_at=CURRENT_TIMESTAMP,admin_reviewed_by=? WHERE id=?`).run((req as any).adminUser.userId,current.id);
        }
        const notices=advanceProcurementQuotation(db,current.customer_org_id,current.id,null,(req as any).adminUser.userId);
        return {request:byTenderId.get(current.id,current.id) as any,notices};
      }).immediate();
      notices.forEach(notice=>publishNotification(io??null,notice));
      res.json({success:true,request:presentTender(request),message:'Admin operational review complete.'});
    } catch(err:any) {res.status(err instanceof TenderWorkflowError?err.status:500).json({error:err.message});}
  });

  // Customer: Approve only the persisted revision the buyer actually viewed.
  router.post('/customer/tender-requests/:id/approve-specs', (req,res)=>{
    try {
      const orgId=requireSessionOrgId(req,res);
      if (!orgId) return;
      const {request,approved,notices}=db.transaction(()=>{
        const current=byBuyerTenderId.get(req.params.id,req.params.id,orgId) as any;
        requirePendingTender(current);
        if (!canManageProcurement(currentBuyer(req)??undefined,current.responsible_user_id)) throw new TenderWorkflowError('Only the responsible buyer may approve this tender.',403);
        requireTenderVersion(current,req.body?.specification_version);
        if (!validAuctionLots(safeJsonParse(current.lots_json,[]),true))
          throw new TenderWorkflowError('Cannot approve invalid lot specifications.');
        if (!tenderSchedule(current.target_date,current.duration_minutes,true))
          throw new TenderWorkflowError('A valid auction start and duration are required before approval.');
        const approved=!tenderWorkflow(current).buyer_approved;
        if (approved) db.prepare(`UPDATE tender_requests SET customer_approved=1,
          customer_approved_at=CURRENT_TIMESTAMP,buyer_approved_version=specification_version WHERE id=?`).run(current.id);
        const notices=advanceProcurementQuotation(db,current.customer_org_id,current.id,null,(req as any).customerUser.userId);
        return {request:byTenderId.get(current.id,current.id) as any,approved,notices};
      }).immediate();
      notices.forEach(notice=>publishNotification(io??null,notice));
      if (approved) createNotification(db,io||null,{
        recipient_role:'admin',title:`Tender Specs Approved: ${request.request_number}`,
        message:`The corporate buyer approved the current specifications for "${request.title}".`,
        type:'tender_request_approved',reference_id:request.id,target_url:`/admin/auctions?reviewRequest=${request.id}`,
      });
      res.json({success:true,request:presentTender(request),message:'Current tender specifications approved.'});
    } catch(err:any) {res.status(err instanceof TenderWorkflowError?err.status:500).json({error:err.message});}
  });

  // Admin: Reject / Decline a Tender Request
  router.post('/admin/tender-requests/:id/reject', (req, res) => {
    try {
      const { reason } = req.body;
      const notice=db.transaction(()=>{
      const existing = db.prepare('SELECT * FROM tender_requests WHERE id = ? OR request_number = ?').get(req.params.id, req.params.id) as any;
      if (!existing) throw new TenderWorkflowError('Tender request not found.',404);
      if (existing.status === 'approved' || existing.converted_auction_id) {
        throw new TenderWorkflowError('Cannot reject a tender request that has already been converted to an auction.');
      }

      db.prepare(`
        UPDATE tender_requests 
        SET status = 'rejected',
            rejection_reason = ?,
            customer_approved = 0
        WHERE id = ?
      `).run(reason || 'Declined by NexTrade Operations Desk.', existing.id);

      if (existing.status==='rejected') return null;
      return persistNotification(db,{
        recipient_role: 'customer',
        ...responsibleRecipient(db,existing.customer_org_id,'tender',existing.id),
        title: `Tender Request Declined: ${existing.request_number}`,
        message: `NexTrade Desk declined request for "${existing.title}": ${reason || 'Declined by desk.'}`,
        type: 'tender_request_rejected',
        reference_id: existing.id,
        target_url: `/customer/dashboard?inspectRequest=${existing.id}`,
      });

      }).immediate();
      publishNotification(io??null,notice);
      if (io) io.emit('requests_updated');
      res.json({ success: true, message: 'Tender request declined.' });
    } catch (err: any) {
      res.status(err instanceof TenderWorkflowError?err.status:500).json({ error: err.message });
    }
  });

  // Admin: Delete / Remove a Tender Request (De-cluttering)
  router.delete('/admin/tender-requests/:id', (req, res) => {
    try {
      const archived=db.transaction(()=>{
        const existing = db.prepare('SELECT id,status FROM tender_requests WHERE id = ? OR request_number = ?')
          .get(req.params.id, req.params.id) as {id:string;status:string}|undefined;
        if (!existing) throw new TenderWorkflowError('Tender request not found.',404);
        if (db.prepare('SELECT 1 FROM billing_obligations WHERE tender_id=?').get(existing.id)) {
          if (existing.status!=='rejected') throw new TenderWorkflowError('This tender is linked to billing history and cannot be deleted.',409);
          db.prepare('INSERT INTO billing_tender_intake_archive(tender_id,actor_id) VALUES (?,?) ON CONFLICT(tender_id) DO NOTHING')
            .run(existing.id,(req as any).adminUser.userId);
          return true;
        }
        db.prepare('DELETE FROM tender_requests WHERE id = ?').run(existing.id);
        return false;
      }).immediate();
      if (io) io.emit('requests_updated');
      res.json({success:true,archived,message:archived?'Tender removed from the intake list. Billing history was retained.':'Tender request permanently removed from database.'});
    } catch (err: any) {
      res.status(err instanceof TenderWorkflowError?err.status:500).json({error:err.message});
    }
  });

  // Conversion reads and validates the current tender while holding the write lock.
  router.post('/admin/tender-requests/:id/convert', (req,res)=>{
    try {
      const baseUrl=(process.env.APP_BASE_URL||'http://localhost:3000').replace(/\/+$/,'');
      const convertTx=db.transaction(()=>{
        const request=byTenderId.get(req.params.id,req.params.id) as any;
        requirePendingTender(request);
        requireTenderVersion(request,req.body?.specification_version);
        const workflow=tenderWorkflow(request);
        if (workflow.conversion_block) throw new TenderWorkflowError(workflow.conversion_block,409);
        const schedule=tenderSchedule(request.target_date,request.duration_minutes,true);
        if (!schedule) throw new TenderWorkflowError('Set a valid future auction schedule before conversion.',409);
        const {start:scheduledStart,end:scheduledEnd,minutes:durationMins}=schedule;
        const lots=safeJsonParse<any[]>(request.lots_json,[]);
        if (!validAuctionLots(lots,true)) throw new TenderWorkflowError('Invalid lot specifications: ceiling must be at least reserve.');
        const org=db.prepare('SELECT name FROM organizations WHERE id=?').get(request.customer_org_id) as {name:string}|undefined;
        if (!org) throw new TenderWorkflowError('Linked corporate organization does not exist.',404);
        const auctionId = allocateAuctionReference(db, org.name);

        if (request.responsible_user_id) requireEligibleAssignee(db,request.customer_org_id,request.responsible_user_id);

        // Insert auction with complete enterprise commercial fields
        db.prepare(`
          INSERT INTO auctions (
            id, title, customer_org_id, scheduled_start, scheduled_end, 
            duration_minutes, anti_sniping_minutes, extension_step_minutes, 
            max_buffer_minutes, current_end, status, category, delivery_location, 
            special_instructions, payment_terms, delivery_timeline, compliance_requirements,responsible_user_id,responsibility_version,created_by_user_id
          )
          VALUES (?, ?, ?, ?, ?, ?, 2, 3, 30, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          auctionId,
          request.title,
          request.customer_org_id,
          scheduledStart.toISOString(),
          scheduledEnd.toISOString(),
          durationMins,
          scheduledEnd.toISOString(),
          'scheduled',
          request.category ?? 'Industrial Procurement',
          request.delivery_location ?? 'Corporate Facility',
          request.instructions_explicit ? request.special_instructions :
            (request.special_instructions || request.special_terms || 'Standard Procurement Settlement'),
          request.payment_terms || null,
          request.delivery_timeline || null,
          request.compliance_requirements || null,request.responsible_user_id,request.responsible_user_id ? 1 : 0,request.created_by_user_id
        );
        linkQuotationObligation(db,request.customer_org_id,request.id,auctionId);
        if (request.responsible_user_id) recordAssignment(db,{organizationId:request.customer_org_id,kind:'auction',recordId:auctionId,
          actorId:(req as any).adminUser.userId,employeeId:request.responsible_user_id,reason:'Responsibility carried forward from tender conversion.'},null,1);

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
          WHERE id=? AND status='pending_review' AND converted_auction_id IS NULL AND specification_version=?
            AND buyer_approved_version=specification_version AND admin_reviewed_version=specification_version
        `).run(auctionId,request.id,request.specification_version);

        if (reqUpdate.changes === 0) {
          throw new TenderWorkflowError('Tender request state changed concurrently. Reload and review the latest revision.',409);
        }

        const observerUrl = `${baseUrl.replace(/\/+$/,'')}/observer/${encodeURIComponent(auctionId)}`;
        const vendorInvites = db.prepare(`
          SELECT ai.token, v.company_name, v.email, v.phone, v.status, (v.password_hash IS NOT NULL AND v.password_hash != '') AS has_pin
          FROM auction_invites ai 
          JOIN vendors v ON ai.vendor_id = v.id 
          WHERE ai.auction_id = ? AND ai.role = 'vendor' AND ai.is_revoked = 0
        `).all(auctionId).map((v: any) => ({
          ...v,
          magicUrl: buildAccessUrl(baseUrl, auctionId, v.token, 'vendor')
        }));

        if (scheduledStart.getTime()<=Date.now()) {
          throw new TenderWorkflowError('The approved start time has passed. Set a revised future schedule and obtain the required approvals.',409);
        }


        const notice=persistNotification(db,{
        recipient_role: 'customer',
        ...responsibleRecipient(db,request.customer_org_id,'auction',auctionId),
        title: `Reverse Auction Room Generated: ${auctionId}`,
        message: `Tender "${request.title}" converted into scheduled auction ${auctionId}. The observer screen and eligible supplier invitations are available.`,
        type: 'auction_live',
        reference_id: auctionId,
        target_url: `/customer/dashboard?auctionId=${auctionId}`,
      });

        return {auctionId,observerUrl,vendorInvites,pendingOnboarding,request,scheduledStart,notice};
      });
      const {auctionId,observerUrl,vendorInvites,pendingOnboarding,request,scheduledStart,notice}=convertTx.immediate();
      publishNotification(io??null,notice);

      if (pendingOnboarding.length > 0) {
        dispatchVendorOnboardingEmails(pendingOnboarding).catch((err) =>
          console.error('Error dispatching supplier onboarding invites on tender conversion:', err)
        );
      }

      // Dispatch eligible invitations after committing the scheduled auction.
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
      res.status(err instanceof TenderWorkflowError || err instanceof ProvisioningError ? err.status : err instanceof SupplierSuspendedError ? 409 : 500)
        .json({ error: err.message || 'Failed to convert tender request.' });
    }
  });

  return router;
}
