import { randomInt, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import {mayUseOperationalInvitations} from '../billing/auction-finance.js';
import { Router } from 'express';
import Database from 'better-sqlite3';
import { requireVendorAuth, parseCookies, validateSession, hashPassword, createSession, sessionCookie } from '../auth.js';
import { scopedReportPath } from '../pdf-storage.js';
import { generateVendorCertificatePdf, type VendorCertificateData } from '../vendor-report-generator.js';
import { validateGSTIN, validatePAN } from '../compliance-validator.js';
import { sendEmail } from '../email-service.js';
import {
  findVendorByOnboardingToken,
  appendTokenHistory,
  resolveOnboardingType,
  isPlaceholderVendorEmail,
} from '../vendor-onboarding.js';
import { parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';

const SUPPLIER_EMAIL_REGEX = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;
function isValidSupplierEmail(value: string): boolean {
  return value.length <= 254 && SUPPLIER_EMAIL_REGEX.test(value) && !isPlaceholderVendorEmail(value);
}

function emailInUse(db: Database.Database, email: string, vendorId: string): boolean {
  const anotherVendor = db.prepare('SELECT id FROM vendors WHERE LOWER(email) = LOWER(?) AND id != ?')
    .get(email, vendorId);
  const platformUser = db.prepare('SELECT id FROM platform_users WHERE LOWER(email) = LOWER(?) AND id != ?')
    .get(email, `usr_${vendorId}`);
  return Boolean(anotherVendor || platformUser);
}

export function createVendorPortalRouter(db: Database.Database, getPresenceCheck?: (auctionId: string, vendorId: string) => boolean): Router {
  const router = Router();

  // Helper to extract authenticated vendorId from session
  const getAuthenticatedVendor = (req: any): any => {
    const cookies = parseCookies(req.headers.cookie);
    const session = validateSession(db, cookies['nta_vendor_session'], 'vendor');
    if (!session || session.role !== 'vendor') return null;

    const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(session.organizationId || session.userId) as any;
    return vendor || { id: session.organizationId, company_name: session.fullName, email: session.email };
  };

  // 0a. Check Vendor Onboarding Info by Token
  router.get('/onboard-info', (req, res) => {
    try {
      const token = ((req.query.token as string) || (req.query.key as string) || '').trim();
      if (!token) {
        return res.status(400).json({ error: 'Onboarding invitation token is required.' });
      }

      const { vendor, expired } = findVendorByOnboardingToken(db, token);

      if (expired) {
        return res.status(403).json({
          error: 'This onboarding invitation link has expired. Please request a fresh invite from the operations desk.',
        });
      }

      if (!vendor) {
        return res.status(404).json({
          error: 'Invalid or expired onboarding invitation link. Please request a new invite from the operations desk.',
        });
      }

      if ((vendor.status === 'blacklisted' || vendor.approval_revoked)) {
        return res.status(403).json({
          error: 'This supplier account has been suspended. Please contact NexTrade compliance.',
        });
      }

      // Track B fix: approved vendors WITHOUT password_hash still need to complete PIN setup
      if (vendor.status === 'pending_approval' || Boolean(vendor.password_hash)) {
        return res.json({
          valid: true,
          alreadyRegistered: true,
          status: vendor.status,
          vendor: {
            id: vendor.id,
            companyName: vendor.company_name || '',
            email: vendor.email,
            status: vendor.status,
          },
        });
      }

      const onboardingType = resolveOnboardingType(vendor);

      res.json({
        valid: true,
        onboardingType,
        vendor: {
          id: vendor.id,
          companyName: vendor.company_name || '',
          email: vendor.email,
          requiresEmailVerification: isPlaceholderVendorEmail(vendor.email),
          contactPerson: vendor.contact_person === 'Representative' ? '' : vendor.contact_person || '',
          phone: vendor.phone === 'N/A' || vendor.phone === '9999999999' ? '' : vendor.phone || '',
          gstin: vendor.gstin || '',
          pan: vendor.pan || '',
          address: vendor.address || '',
          status: vendor.status,
          hasPassword: Boolean(vendor.password_hash),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error checking onboarding info' });
    }
  });

  // 0a-1. Verify the real email of suppliers originally created with a placeholder.
  // This is intentionally unavailable for changing an already registered email.
  router.post('/send-email-verification', async (req, res) => {
    try {
      const token = String(req.body?.token || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const { vendor, expired } = findVendorByOnboardingToken(db, token);
      if (!vendor || expired || (vendor.status === 'blacklisted' || vendor.approval_revoked) || vendor.status === 'pending_approval' || vendor.password_hash) {
        return res.status(403).json({ error: 'A valid, incomplete supplier invitation is required.' });
      }
      if (!isPlaceholderVendorEmail(vendor.email)) {
        return res.status(400).json({ error: 'This supplier already has a registered email address.' });
      }
      if (!isValidSupplierEmail(email)) return res.status(400).json({ error: 'Enter a valid corporate email address.' });
      if (!(process.env.SMTP_USER && process.env.SMTP_PASS) && !process.env.RESEND_API_KEY) {
        return res.status(503).json({ error: 'Email verification requires a configured SMTP or Resend mail provider. Ask the administrator to check .env.' });
      }
      if (emailInUse(db, email, vendor.id)) return res.status(409).json({ error: 'This email belongs to another account.' });

      const now = Date.now();
      const existing = db.prepare('SELECT * FROM vendor_email_verifications WHERE vendor_id = ?').get(vendor.id) as any;
      if (existing && now - Date.parse(existing.created_at) < 60_000) {
        return res.status(429).json({ error: 'Please wait 60 seconds before requesting another code.' });
      }
      const windowStarted = existing && now - Date.parse(existing.window_started_at) < 86400_000
        ? existing.window_started_at : new Date(now).toISOString();
      const count = windowStarted === existing?.window_started_at ? existing.send_count + 1 : 1;
      if (count > 10) return res.status(429).json({ error: 'Too many email codes requested today. Try again tomorrow.' });

      const code = String(randomInt(100000, 1000000));
      const salt = randomBytes(16).toString('hex');
      const hash = createHash('sha256').update(`${salt}:${code}`).digest('hex');
      const result = await sendEmail({
        to: email,
        subject: 'Verify your NexTrade supplier email',
        html: `<p>Your NexTrade supplier registration code is <strong style="font-size:22px">${code}</strong>.</p><p>This code expires in 10 minutes. Do not share it with anyone.</p>`,
      });
      if (!result.success) return res.status(503).json({ error: 'Verification email could not be delivered. Check the email address or contact your administrator.' });

      // Only store a code after the mail provider confirms acceptance.
      db.prepare(`INSERT INTO vendor_email_verifications (
          vendor_id, email, code_hash, salt, expires_at, created_at, window_started_at, send_count, attempts_remaining
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 5)
        ON CONFLICT(vendor_id) DO UPDATE SET
          email=excluded.email, code_hash=excluded.code_hash, salt=excluded.salt,
          expires_at=excluded.expires_at, created_at=excluded.created_at,
          window_started_at=excluded.window_started_at, send_count=excluded.send_count,
          attempts_remaining=5
      `).run(vendor.id, email, hash, salt, new Date(now + 600_000).toISOString(), new Date(now).toISOString(), windowStarted, count);
      return res.json({ success: true, message: 'Verification code sent to your email. It expires in 10 minutes.' });
    } catch (err: any) {
      return res.status(500).json({ error: 'Unable to send verification code.' });
    }
  });

  // 0b. Complete Onboarding / PIN Setup
  router.post('/complete-onboarding', (req, res) => {
    try {
      const { token, company_name, contact_person, phone, gstin, pan, address, pin, email, email_verification_code } = req.body;
      if (!token || !pin) {
        return res.status(400).json({ error: 'Token and 6-digit access PIN are required.' });
      }

      if (String(pin).trim().length < 6) {
        return res.status(400).json({ error: 'Access PIN must be at least 6 characters / digits.' });
      }

      const tokenStr = String(token).trim();
      const { vendor, expired } = findVendorByOnboardingToken(db, tokenStr);

      if (expired) {
        return res.status(403).json({ error: 'This onboarding link has expired. Please request a fresh invite from the operations desk.' });
      }

      if (!vendor) {
        return res.status(404).json({ error: 'Invalid or expired onboarding token.' });
      }

      if ((vendor.status === 'blacklisted' || vendor.approval_revoked)) {
        return res.status(403).json({
          error: 'This supplier account has been suspended. Please contact NexTrade compliance.',
        });
      }

      // Only block if KYC is already under review OR already approved WITH a configured PIN
      if (vendor.status === 'pending_approval' || Boolean(vendor.password_hash)) {
        return res.status(400).json({
          error: `This supplier account is already ${vendor.status === 'approved' ? 'approved' : 'pending review'}. Please log in.`,
        });
      }

      const updatedHistory = appendTokenHistory(vendor.token_history, tokenStr);
      const onboardingType = resolveOnboardingType(vendor);
      const pinHash = hashPassword(String(pin).trim());

      if (onboardingType === 'full') {
        const compName = (company_name || vendor.company_name || '').trim();
        const contact = (contact_person || vendor.contact_person || '').trim();
        const ph = (phone || vendor.phone || '').trim();
        const gst = (gstin || vendor.gstin || '').trim().toUpperCase();
        const pn = (pan || vendor.pan || '').trim().toUpperCase();
        const addr = (address || vendor.address || '').trim();

        if (!compName || !contact || contact === 'Representative' || !ph || ph === 'N/A' || !gst || !pn) {
          return res.status(400).json({
            error: 'All fields (Legal Company Name, Contact Person, Phone, GSTIN, PAN) are required for KYC onboarding.',
          });
        }

        const gstCheck = validateGSTIN(gst);
        if (!gstCheck.isValid) {
          return res.status(400).json({ error: gstCheck.error || 'Invalid 15-character GSTIN.' });
        }

        const panCheck = validatePAN(pn);
        if (!panCheck.isValid) {
          return res.status(400).json({ error: panCheck.error || 'Invalid 10-character PAN.' });
        }

        const panInGstin = gst.substring(2, 12);
        if (panInGstin !== pn) {
          return res.status(400).json({
            error: `PAN mismatch: Submitted PAN (${pn}) does not match PAN embedded inside GSTIN (${panInGstin}).`,
          });
        }

        let verifiedEmail = String(vendor.email || '').trim().toLowerCase();
        const verifiedByCode = isPlaceholderVendorEmail(verifiedEmail);
        if (verifiedByCode) {
          const requestedEmail = String(email || '').trim().toLowerCase();
          const code = String(email_verification_code || '').trim();
          if (!isValidSupplierEmail(requestedEmail) || !/^\d{6}$/.test(code)) {
            return res.status(400).json({ error: 'A real email and its 6-digit verification code are required.' });
          }
          if (emailInUse(db, requestedEmail, vendor.id)) {
            return res.status(409).json({ error: 'This email belongs to another account.' });
          }
          const verification = db.prepare('SELECT * FROM vendor_email_verifications WHERE vendor_id = ?').get(vendor.id) as any;
          if (!verification || verification.email !== requestedEmail ||
              Date.parse(verification.expires_at) <= Date.now() || verification.attempts_remaining <= 0) {
            return res.status(403).json({ error: 'Email code expired or unavailable. Request a new code.' });
          }
          const suppliedHash = createHash('sha256').update(`${verification.salt}:${code}`).digest();
          const storedHash = Buffer.from(verification.code_hash, 'hex');
          if (storedHash.length !== suppliedHash.length || !timingSafeEqual(storedHash, suppliedHash)) {
            db.prepare('UPDATE vendor_email_verifications SET attempts_remaining = attempts_remaining - 1 WHERE vendor_id = ?').run(vendor.id);
            return res.status(403).json({ error: 'Incorrect email verification code.' });
          }
          verifiedEmail = requestedEmail;
        }

        if (emailInUse(db, verifiedEmail, vendor.id)) {
          return res.status(409).json({ error: 'This email belongs to another account.' });
        }

        // Atomic registration: a user record failure must never leave a vendor
        // marked registered without a usable login or with their code consumed.
        const uId = `usr_${vendor.id}`;
        db.transaction(() => {
          db.prepare(`
            UPDATE vendors
            SET company_name = ?, contact_person = ?, phone = ?, gstin = ?, pan = ?, address = ?, email = ?,
                password_hash = ?, status = 'pending_approval', onboarding_token = NULL,
                onboarding_token_expires_at = NULL, token_history = ?
            WHERE id = ?
          `).run(compName, contact, ph, gst, pn, addr, verifiedEmail, pinHash, updatedHistory, vendor.id);
          db.prepare(`
            INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name)
            VALUES (?, ?, ?, 'vendor', NULL, ?)
            ON CONFLICT(id) DO UPDATE SET email = excluded.email,
              password_hash = excluded.password_hash, full_name = excluded.full_name, status = 'active'
          `).run(uId, verifiedEmail, pinHash, compName);
          if (verifiedByCode) db.prepare('INSERT INTO vendor_verified_emails VALUES (?,?,?) ON CONFLICT(vendor_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at')
            .run(vendor.id,verifiedEmail,Date.now());
          db.prepare('DELETE FROM vendor_email_verifications WHERE vendor_id = ?').run(vendor.id);
        })();

        return res.json({
          success: true,
          status: 'pending_approval',
          message:
            'Your supplier profile & KYC has been submitted successfully! NexTrade Operations Desk will review and approve your application. You will be able to log in once approved.',
        });
      } else {
        // PIN Setup Only -> Direct Activation
        if (emailInUse(db, String(vendor.email).toLowerCase(), vendor.id)) {
          return res.status(409).json({ error: 'This email belongs to another account.' });
        }
        const uId = `usr_${vendor.id}`;
        db.transaction(() => {
          db.prepare(`UPDATE vendors
            SET password_hash = ?, status = 'approved', onboarding_token = NULL,
                onboarding_token_expires_at = NULL, token_history = ? WHERE id = ?
          `).run(pinHash, updatedHistory, vendor.id);
          db.prepare(`
            INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name)
            VALUES (?, ?, ?, 'vendor', NULL, ?)
            ON CONFLICT(id) DO UPDATE SET email = excluded.email,
              password_hash = excluded.password_hash, full_name = excluded.full_name, status = 'active'
          `).run(uId, String(vendor.email).toLowerCase(), pinHash, vendor.company_name);
        })();

        // Auto-login session
        const sessionId = createSession(db, uId, 'vendor', vendor.id, 30);
        res.setHeader(
          'Set-Cookie',
          sessionCookie('nta_vendor_session', sessionId, 30)
        );

        return res.json({
          success: true,
          status: 'approved',
          redirect: '/vendor/dashboard',
          message: 'Security PIN set successfully! Your account is activated.',
        });
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error completing supplier onboarding' });
    }
  });

  const invitationScope=`i.vendor_id=@vendor AND i.role='vendor' AND (i.is_revoked=0 OR (a.status='cancelled' AND EXISTS(
    SELECT 1 FROM billing_cancellation_vendors c WHERE c.auction_id=a.id AND c.vendor_id=i.vendor_id)))
    AND (datetime(i.expires_at)>datetime('now') OR a.status IN ('ended','cancelled'))
    AND i.id=(SELECT newest.id FROM auction_invites newest WHERE newest.auction_id=a.id AND newest.vendor_id=@vendor
      AND newest.role='vendor' AND (newest.is_revoked=0 OR (a.status='cancelled' AND EXISTS(
        SELECT 1 FROM billing_cancellation_vendors c WHERE c.auction_id=a.id AND c.vendor_id=@vendor)))
      AND (datetime(newest.expires_at)>datetime('now') OR a.status IN ('ended','cancelled'))
      ORDER BY datetime(newest.expires_at) DESC,newest.created_at DESC,newest.id LIMIT 1)`;
  const invitationJoin=`FROM auction_invites i JOIN auctions a ON a.id=i.auction_id LEFT JOIN organizations o ON o.id=a.customer_org_id`;

  // 1. Get all tenders for the authenticated supplier. The Hub loads terminal history separately.
  router.get('/tenders', requireVendorAuth(db), (req, res) => {
    try {
      const vendorId = (req as any).vendorId;

      const activeOnly=req.query.history==='separate';
      const invites = db.prepare(`
        SELECT 
          CASE WHEN i.is_revoked=0 THEN i.token END AS token, i.expires_at,
          a.id as auction_id, a.title, a.category, a.status,
          a.scheduled_start, a.current_end, a.duration_minutes, a.delivery_location,
          o.name as customer_name
        ${invitationJoin} WHERE ${invitationScope} AND (@active=0 OR a.status NOT IN ('ended','cancelled'))
        ORDER BY a.scheduled_start DESC
      `).all({vendor:vendorId,active:Number(activeOnly)}) as any[];

      // Enhance with lot statistics per auction
      const tendersWithStats = invites.filter(inv=>inv.status!=='scheduled'||mayUseOperationalInvitations(db,inv.auction_id)).map((inv) => {
        const lots = db.prepare(`
          SELECT id, lot_number, product_name, quantity, uom, start_price, 
                 current_lowest_bid, current_l1_vendor_id, status
          FROM lots
          WHERE auction_id = ?
        `).all(inv.auction_id) as any[];

        const myL1Wins = inv.status === 'cancelled' ? 0 : lots.filter((l) => l.current_l1_vendor_id === vendorId).length;
        const totalLots = lots.length;

        // Check if anyone from this company is currently inside the room
        const isManned = getPresenceCheck ? getPresenceCheck(inv.auction_id, vendorId) : false;

        return {
          auctionId: inv.auction_id,
          title: inv.title,
          category: inv.category || 'General Procurement',
          status: inv.status,
          customerName: inv.customer_name || 'Enterprise Buyer',
          deliveryLocation: inv.delivery_location || 'Plant Site',
          scheduledStart: inv.scheduled_start,
          currentEnd: inv.current_end,
          durationMinutes: inv.duration_minutes,
          token: inv.token,
          totalLots,
          myL1Wins,
          isManned,
        };
      });

      const live = tendersWithStats.filter((t) => t.status === 'live' || t.status === 'extended');
      const upcoming = tendersWithStats.filter((t) => t.status === 'scheduled');
      const concluded = tendersWithStats.filter((t) => t.status === 'ended' || t.status === 'cancelled');

      res.json({
        live,
        upcoming,
        concluded,
        ...(activeOnly?{historyTotal:db.prepare(`SELECT count(*) ${invitationJoin} WHERE ${invitationScope} AND a.status IN ('ended','cancelled')`)
          .pluck().get({vendor:vendorId})}:{}),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error fetching vendor tenders' });
    }
  });

  router.get('/tenders/history',requireVendorAuth(db),(req,res)=>{
    const vendor=(req as any).vendorId;
    const page=Number(req.query.page??0);
    const status=req.query.status??'';
    const query=typeof req.query.q==='string'?req.query.q.trim().slice(0,120).toLowerCase():'';
    if (!Number.isSafeInteger(page)||page<0||page>10000||typeof status!=='string'||!['','ended','cancelled'].includes(status))
      return res.status(400).json({error:'Invalid supplier history filter.'});
    const rows=db.prepare(`SELECT a.id AS auctionId,a.title,a.status,a.current_end AS currentEnd,
      coalesce(o.name,'Enterprise Buyer') AS customerName,
      (SELECT count(*) FROM lots l WHERE l.auction_id=a.id) AS totalLots,
      CASE WHEN a.status='cancelled' THEN 0 ELSE (SELECT count(*) FROM lots l WHERE l.auction_id=a.id AND l.current_l1_vendor_id=@vendor) END AS myL1Wins
      ${invitationJoin} WHERE ${invitationScope} AND a.status IN ('ended','cancelled') AND (@status='' OR a.status=@status)
      AND instr(lower(a.id||' '||a.title||' '||coalesce(o.name,'')||' '||coalesce(a.category,'')||' '||coalesce(a.delivery_location,'')),@query)>0
      ORDER BY datetime(a.current_end) DESC,a.id LIMIT 21 OFFSET @offset`).all({vendor,status,query,offset:page*20});
    res.json({rows:rows.slice(0,20),more:rows.length>20});
  });

  // 2. Download Confidential Supplier Outcome Certificate PDF
  router.get('/reports/:auctionId', async (req, res) => {
    try {
      const auctionId = req.params.auctionId;

      // Certificates are private documents, not bearer-link resources. An existing
      // authorized supplier session is sufficient; URL tokens cannot change identity.
      const vendor = getAuthenticatedVendor(req);
      if (!vendor) {
        return res.status(401).json({ error: 'Sign in to your supplier account to download this certificate.' });
      }
      const vendorId: string = vendor.id;
      const invitation = db.prepare(`SELECT 1 FROM auction_invites
        WHERE auction_id=? AND vendor_id=? AND role='vendor' AND is_revoked=0
        UNION ALL SELECT 1 FROM billing_cancellation_vendors c JOIN auctions a ON a.id=c.auction_id AND a.status='cancelled'
        WHERE c.auction_id=? AND c.vendor_id=? LIMIT 1`).get(auctionId,vendorId,auctionId,vendorId);
      if (!invitation) {
        return res.status(403).json({ error: 'Your company is not authorized for this auction.' });
      }
      if (!vendor || (vendor.status === 'blacklisted' || vendor.approval_revoked)) {
        return res.status(403).json({ error: 'Supplier account is not eligible to download certificates.' });
      }

      const auction = db.prepare(`
        SELECT a.*, o.name as customer_org_name 
        FROM auctions a 
        LEFT JOIN organizations o ON a.customer_org_id = o.id 
        WHERE a.id = ?
      `).get(auctionId) as any;

      if (!auction) {
        return res.status(404).json({ error: 'Tender record not found.' });
      }

      const currentEnd = parseUtcTimestamp(auction.current_end);
      if ((auction.status === 'live' || auction.status === 'extended') && currentEnd && currentEnd <= new Date()) {
        closeExpiredAuction(db, auction.id);
        auction.status = 'ended';
      }

      if (auction.status === 'cancelled') {
        // A cancellation is not an award. Provide a factual notice, not a winner certificate.
        const PDFDocument = (await import('pdfkit')).default;
        const pdf = new PDFDocument({ size: 'A4', margin: 55 });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Cancellation_${auction.id}.pdf"`);
        pdf.pipe(res);
        pdf.fontSize(19).text('NEXTRADE AUCTIONS - CANCELLATION NOTICE');
        pdf.moveDown().fontSize(11).text(`Auction: ${auction.id}`);
        pdf.text(`Tender: ${auction.title}`);
        pdf.text(`Supplier: ${vendor.company_name}`);
        pdf.text(`Buyer: ${auction.customer_org_name || 'Enterprise Client'}`);
        pdf.moveDown().text('This auction was cancelled. No winning supplier or purchase order is implied by any recorded bids.');
        pdf.moveDown().fontSize(9).text(`Generated: ${new Date().toISOString()}`);
        pdf.end();
        return;
      }
      if (auction.status !== 'ended') {
        return res.status(400).json({ error: 'Outcome certificate is only available after the auction has concluded.' });
      }

      // Fetch lots and determine my wins and last bids
      const lots = db.prepare(`
        SELECT * FROM lots WHERE auction_id = ? ORDER BY lot_number ASC
      `).all(auctionId) as any[];

      const lotSummaries = lots.map((l) => {
        const myLastBidRow = db.prepare(`
          SELECT amount FROM bids WHERE lot_id = ? AND vendor_id = ? ORDER BY amount ASC LIMIT 1
        `).get(l.id, vendorId) as any;

        return {
          lotNumber: l.lot_number,
          productName: l.product_name,
          quantity: l.quantity,
          uom: l.uom,
          // A supplier may see its own current L1 offer, not a rival's confidential price.
          winningL1Bid: l.current_l1_vendor_id === vendorId ? (l.current_lowest_bid ?? null) : null,
          hasBids: l.current_lowest_bid !== null,
          isMyWin: l.current_l1_vendor_id === vendorId,
          myLastBid: myLastBidRow?.amount ?? null,
          status: l.status,
        };
      });

      // Fetch all bids placed by this vendor in this auction
      const myBidsHistory = db.prepare(`
        SELECT b.amount, b.created_at as timestamp, l.lot_number as lotNumber, l.product_name as productName
        FROM bids b
        JOIN lots l ON b.lot_id = l.id
        WHERE l.auction_id = ? AND b.vendor_id = ?
        ORDER BY b.created_at DESC
      `).all(auctionId, vendorId) as any[];

      const certificateData: VendorCertificateData = {
        auctionId: auction.id,
        auctionTitle: auction.title,
        customerOrgName: auction.customer_org_name || 'Enterprise Client',
        vendorId: vendor.id,
        vendorCompanyName: vendor.company_name,
        vendorContactPerson: vendor.contact_person,
        vendorEmail: vendor.email,
        vendorGstin: vendor.gstin,
        vendorPan: vendor.pan,
        concludedAt: auction.current_end,
        lots: lotSummaries,
        myBidsHistory,
      };

      const fileSafe = (value: string) => String(value).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0,100);
      const filename = `Supplier_Certificate_${fileSafe(auction.id)}_${fileSafe(vendor.id)}.pdf`;
      const outputPath = scopedReportPath('data/reports', filename, auction.id, vendor.id);

      await generateVendorCertificatePdf(certificateData, outputPath);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.sendFile(outputPath);
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error generating vendor certificate' });
    }
  });

  // 3. Vendor Team Members API
  router.get('/team', requireVendorAuth(db), (req, res) => {
    try {
      const vendorId = (req as any).vendorId;
      const team = db
        .prepare('SELECT * FROM vendor_team_members WHERE vendor_id = ? ORDER BY created_at ASC')
        .all(vendorId);
      res.json({ team });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error fetching vendor team members' });
    }
  });

  router.post('/team', requireVendorAuth(db), (req, res) => {
    try {
      const vendorId = (req as any).vendorId;
      const { full_name, email, phone, role } = req.body;
      if (!full_name || !email) {
        return res.status(400).json({ error: 'Full name and email are required.' });
      }

      const id = `vtm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      db.prepare(`
        INSERT INTO vendor_team_members (id, vendor_id, full_name, email, phone, role, status)
        VALUES (?, ?, ?, ?, ?, ?, 'active')
      `).run(id, vendorId, full_name.trim(), email.trim().toLowerCase(), (phone || '').trim(), role || 'primary_bidder');

      res.json({
        success: true,
        member: { id, full_name: full_name.trim(), email: email.trim().toLowerCase(), role: role || 'primary_bidder' },
        message: 'Team member added successfully.',
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Error adding team member' });
    }
  });

  router.delete('/team/:id', requireVendorAuth(db), (req, res) => {
    try {
      const vendorId = (req as any).vendorId;
      db.prepare('DELETE FROM vendor_team_members WHERE id = ? AND vendor_id = ?').run(req.params.id, vendorId);
      res.json({ success: true, message: 'Team member removed.' });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Error deleting team member' });
    }
  });

  return router;
}

