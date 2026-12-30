import { randomInt, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import Database from 'better-sqlite3';
import { requireVendorAuth, hashPassword, createSession, sessionCookie } from '../auth.js';
import { validateGSTIN, validatePAN } from '../compliance-validator.js';
import { sendEmail } from '../email-service.js';
import {
  findVendorByOnboardingToken,
  appendTokenHistory,
  resolveOnboardingType,
  isPlaceholderVendorEmail,
} from '../vendor-onboarding.js';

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

export function createVendorPortalRouter(db: Database.Database, getPresenceCheck?: (auctionId: string, vendorId: string) => boolean, io?: import('socket.io').Server): Router {
  const router = Router();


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

  // 1. Get all tenders for the authenticated supplier
  router.get('/tenders', requireVendorAuth(db), (req, res) => {
    try {
      const vendorId = (req as any).vendorId;

      // Find all auctions invited to this vendor
      const invites = db.prepare(`
        SELECT 
          i.token, i.expires_at,
          a.id as auction_id, a.title, a.category, a.status,
          a.auction_type, a.reschedule_required, a.scheduled_start, a.current_end, a.duration_minutes, a.delivery_location,
          o.name as customer_name
        FROM auction_invites i
        JOIN auctions a ON i.auction_id = a.id
        LEFT JOIN organizations o ON a.customer_org_id = o.id
        WHERE i.vendor_id = ? AND i.is_revoked = 0 AND i.role='vendor' AND (?=0 OR a.status NOT IN ('ended','cancelled'))
          AND (datetime(i.expires_at) > datetime('now') OR a.status IN ('ended','cancelled'))
          AND i.id = (
            SELECT i2.id FROM auction_invites i2
            WHERE i2.auction_id = i.auction_id AND i2.vendor_id = i.vendor_id
              AND i2.is_revoked = 0 AND i2.role='vendor'
              AND (datetime(i2.expires_at) > datetime('now') OR a.status IN ('ended','cancelled'))
            ORDER BY datetime(i2.expires_at) DESC, i2.created_at DESC LIMIT 1
          )
        ORDER BY a.scheduled_start DESC
      `).all(vendorId,Number(req.query.history==='separate')) as any[];

      // Enhance with lot statistics per auction
      const tendersWithStats = invites.map((inv) => {
        const lots = db.prepare(`
          SELECT id, lot_number, product_name, quantity, uom, start_price, 
                 current_best_bid AS current_lowest_bid, current_leading_bidder_id AS current_l1_vendor_id, status
          FROM lots
          WHERE auction_id = ?
        `).all(inv.auction_id) as any[];

        const myL1Wins = inv.status === 'cancelled' ? 0 : lots.filter((l) => l.current_l1_vendor_id === vendorId).length;
        const totalLots = lots.length;

        // Check if anyone from this company is currently inside the room
        const isManned = getPresenceCheck ? getPresenceCheck(inv.auction_id, vendorId) : false;

        return {
          auctionId: inv.auction_id, auction_type: inv.auction_type,
          title: inv.title,
          category: inv.category || 'General Procurement',
          status: inv.status,
          customerName: inv.customer_name || 'Enterprise Buyer',
          deliveryLocation: inv.delivery_location || 'Plant Site',
          scheduledStart: inv.scheduled_start,
          postponed: !!inv.reschedule_required,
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

      const updates=db.prepare('SELECT id,auction_id,message,created_at FROM supplier_updates WHERE vendor_id=? ORDER BY id DESC LIMIT 20').all(vendorId);
      res.json({updates,
        historyTotal:db.prepare(`SELECT count(DISTINCT a.id) FROM auctions a JOIN auction_invites i ON i.auction_id=a.id
          WHERE i.vendor_id=? AND i.role='vendor' AND i.is_revoked=0 AND a.status IN ('ended','cancelled')`).pluck().get(vendorId),
        live,
        upcoming,
        concluded,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Error fetching vendor tenders' });
    }
  });

  router.get('/tenders/history',requireVendorAuth(db),(req,res)=>{
    const vendor=(req as any).vendorId;
    const page=Number(req.query.page??0);
    const status=req.query.status??'';
    const type=req.query.auction_type??'';
    if (typeof type!=='string'||!['','reverse','forward'].includes(type))
      return res.status(400).json({error:'Invalid auction type filter.'});
    const query=typeof req.query.q==='string'?req.query.q.trim().slice(0,120).toLowerCase():'';
    if (!Number.isSafeInteger(page)||page<0||page>10000||typeof status!=='string'||!['','ended','cancelled'].includes(status))
      return res.status(400).json({error:'Invalid supplier history filter.'});
    const rows=db.prepare(`SELECT count(*) OVER() AS matched,a.id AS auctionId,a.auction_type,a.title,a.status,a.current_end AS currentEnd,
      coalesce(o.name,'Enterprise Buyer') AS customerName,
      (SELECT count(*) FROM lots l WHERE l.auction_id=a.id) AS totalLots,
      CASE WHEN a.status='cancelled' THEN 0 ELSE (SELECT count(*) FROM lots l WHERE l.auction_id=a.id AND l.current_leading_bidder_id=@vendor) END AS myL1Wins
      FROM auctions a LEFT JOIN organizations o ON o.id=a.customer_org_id WHERE EXISTS
        (SELECT 1 FROM auction_invites i WHERE i.auction_id=a.id AND i.vendor_id=@vendor AND i.role='vendor' AND i.is_revoked=0) AND a.status IN ('ended','cancelled') AND (@status='' OR a.status=@status)
      AND instr(lower(a.id||' '||a.title||' '||coalesce(o.name,'')||' '||coalesce(a.category,'')||' '||coalesce(a.delivery_location,'')),@query)>0
      AND (@type='' OR a.auction_type=@type)
      ORDER BY datetime(a.current_end) DESC,a.id LIMIT 21 OFFSET @offset`).all({vendor,status,query,type,offset:page*20}) as {matched:number}[];
    res.json({rows:rows.slice(0,20).map(({matched,...row})=>row),more:rows.length>20,total:rows[0]?.matched??0});
  });

  // Previously saved supplier links must never serve a document.
  router.get('/reports/:auctionId', requireVendorAuth(db), (_req,res) => {
    res.status(403).json({error:'Contact NexTrade Operations for an official copy.'});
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

