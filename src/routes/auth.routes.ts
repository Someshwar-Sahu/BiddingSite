import {vendorReturnPath} from '../vendor-return-path.js';
import {passwordIssue} from '../customer-password.js';
import {logOperation} from '../operations-log.js';
import {releaseDisconnectedVendorSeats} from '../sockets/auction-socket.js';
import { Router } from 'express';
import { clearRegistrationSession, registrationCookie, registrationLogin } from '../customer-registration-auth.js';
import Database from 'better-sqlite3';
import type { Server as SocketIOServer } from 'socket.io';
import {
  verifyPassword,
  createSession,
  validateSession,
  parseCookies,
  hashPassword,
  isLegacyPasswordHash,
  sessionCookie,
  getAdminCount,
  createInitialAdmin,
} from '../auth.js';

export function createAuthRouter(db: Database.Database, io?: SocketIOServer): Router {
  const terminateSessionSockets = (cookieName: string, sessionId: string) => {
    if (!io || !sessionId) return;
    for (const socket of io.sockets.sockets.values()) {
      // A browser sends all portal cookies, even on an unrelated bidding socket.
      const {roomAuth, notificationAuth} = socket.data;
      if (parseCookies(socket.handshake.headers.cookie)[cookieName] === sessionId &&
          (roomAuth?.sessionId === sessionId || notificationAuth?.sessionId === sessionId ||
           (!roomAuth && !notificationAuth))) {
        socket.disconnect(true);
      }
    }
  };
  const replaceCustomerSession = (cookieHeader: string | undefined, userId: string, organizationId: string) => {
    const previous = parseCookies(cookieHeader)['nta_customer_session'];
    const sessionId = db.transaction(() => {
      if (!db.prepare("SELECT 1 FROM platform_users WHERE id=? AND organization_id=? AND role='customer' AND status='active'").get(userId,organizationId)) return null;
      const next = createSession(db, userId, 'customer', organizationId, 7);
      if (previous) db.prepare("DELETE FROM user_sessions WHERE session_id = ? AND role = 'customer'").run(previous);
      return next;
    }).immediate();
    if (sessionId && previous) terminateSessionSockets('nta_customer_session', previous);
    return sessionId;
  };
  const router = Router();

  // Per-identity throttling: important for short supplier PINs. Avoid blanket per-IP
  // blocking behind ngrok, where many customers may appear to share one proxy IP.
  const attempts = new Map<string, { count: number; reset: number }>();
  const windowMs = 15 * 60_000;
  const maxFailures = 10;
  const maxTracked=10000;
  let sweepAt=0;
  type Realm='admin'|'customer'|'vendor';
  function blocked(realm: Realm, email: string): boolean {
    const now=Date.now();
    if(now>=sweepAt){
      for(const [key,value] of attempts)if(now>=value.reset)attempts.delete(key);
      sweepAt=now+60000;
    }
    const k = `${realm}:${email}`;
    const v = attempts.get(k);
    if (!v || Date.now() >= v.reset) { attempts.delete(k); return false; }
    if(v.count<maxFailures)return false;
    logOperation({event:'login',realm,status:'throttled'});
    return true;
  }
  function failed(realm: Realm, email: string) {
    logOperation({event:'login',realm,status:'failed'});
    const k = `${realm}:${email}`;
    const v = attempts.get(k);
    if (!v || Date.now() >= v.reset) {
      if(attempts.size>=maxTracked){
        const oldest=attempts.keys().next().value;
        if(oldest!==undefined)attempts.delete(oldest);
      }
      attempts.set(k, {count: 1, reset: Date.now() + windowMs});
    }
    else v.count++;
  }
  function succeeded(realm: string, email: string) { attempts.delete(`${realm}:${email}`); }

  // ==========================================
  // REALM 1: ADMIN AUTHENTICATION & FIRST-BOOT SETUP
  // ==========================================

  // Check whether first-run superadmin setup is still required
  router.get('/admin/setup-status', (_req, res) => {
    try {
      const needsSetup = getAdminCount(db) === 0;
      res.json({ needsSetup });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // One-time initial administrator creation (permanently locked once 1 admin exists)
  router.post('/admin/setup', (req, res) => {
    try {
      const { email, password, confirmPassword, fullName } = req.body || {};

      if (confirmPassword !== undefined && password !== confirmPassword) {
        return res.status(400).json({ error: 'Password and confirmation do not match.' });
      }

      const admin = createInitialAdmin(db, {
        email: String(email || ''),
        password: String(password || ''),
        fullName: String(fullName || ''),
      });

      const sessionId = createSession(db, admin.id, 'admin', undefined, 7);
      res.setHeader(
        'Set-Cookie',
        sessionCookie('nta_admin_session', sessionId, 7, 'Strict')
      );

      res.json({
        success: true,
        message: 'Initial administrator account created.',
        user: { id: admin.id, email: admin.email, full_name: admin.fullName },
        redirect: '/admin/auctions',
      });
    } catch (err: any) {
      const status = err.statusCode || 400;
      res.status(status).json({ error: err.message || 'Unable to create administrator account.' });
    }
  });

  // Admin Login
  router.post('/admin/login', (req, res) => {
    try {
      const { email, password } = req.body;

      if (typeof email!=='string'||email.length>254||!email.trim()||typeof password!=='string'||!password) {
        return res.status(400).json({ error: 'Please enter both admin email and password.' });
      }

      const cleanEmail = String(email).trim().toLowerCase();
      if (blocked('admin', cleanEmail)) return res.status(429).json({error: 'Too many failed login attempts. Try again in 15 minutes.'});
      const user = db.prepare('SELECT * FROM platform_users WHERE LOWER(email) = ? AND role = ?')
        .get(cleanEmail, 'admin') as any;
      if (!user || !verifyPassword(password, user.password_hash)) {
        failed('admin', cleanEmail);
        return res.status(401).json({ error: 'Invalid admin credentials.' });
      }
      succeeded('admin', cleanEmail);
      if (isLegacyPasswordHash(user.password_hash)) {
        db.prepare('UPDATE platform_users SET password_hash = ? WHERE id = ? AND role = ?')
          .run(hashPassword(password), user.id, 'admin');
      }

      // Create session
      const sessionId = createSession(db, user.id, 'admin', undefined, 7);

      // Set HttpOnly SameSite cookie
      res.setHeader(
        'Set-Cookie',
        sessionCookie('nta_admin_session', sessionId, 7, 'Strict')
      );

      res.json({
        success: true,
        message: 'Admin authentication successful.',
        user: { id: user.id, email: user.email, full_name: user.full_name },
        redirect: '/admin/auctions',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Admin Logout
  router.get('/admin/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = validateSession(db, parseCookies(req.headers.cookie)['nta_admin_session'], 'admin');
    if (!session || session.role !== 'admin') return res.status(401).json({authenticated:false});
    res.json({authenticated:true, user:{userId:session.userId}});
  });

  router.post('/admin/logout', (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const sessionId = cookies['nta_admin_session'];
      if (sessionId) {
        db.prepare("DELETE FROM user_sessions WHERE session_id = ? AND role = 'admin'").run(sessionId);
        terminateSessionSockets('nta_admin_session', sessionId);
      }
      res.setHeader('Set-Cookie', sessionCookie('nta_admin_session', '', 0, 'Strict'));
      res.json({ success: true, redirect: '/admin/login' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==========================================
  // REALM 2: CUSTOMER ENTERPRISE AUTHENTICATION
  // ==========================================

  // Customer Login
  router.post('/customer/login', (req, res) => {
    try {
      const { email, password } = req.body;

      if (typeof email !== 'string' || typeof password !== 'string' || email.length>254 || !email.trim() || !password) {
        return res.status(400).json({ error: 'Please provide your corporate email and password.' });
      }

      const cleanEmail = String(email).trim().toLowerCase();
      if (blocked('customer', cleanEmail)) return res.status(429).json({error: 'Too many failed login attempts. Try again in 15 minutes.'});
      const user = db.prepare('SELECT * FROM platform_users WHERE LOWER(email) = ? AND role = ?')
        .get(cleanEmail, 'customer') as any;

      if ((!user || user.status==='pending_registration') && password.length<=256 && Array.from(password).length<=128) {
        const scoped=registrationLogin(db,cleanEmail,password,req.headers.cookie);
        if (scoped) {
          succeeded('customer',cleanEmail);
          const previous=parseCookies(req.headers.cookie)['nta_customer_session'];
          if (previous) {
            db.prepare("DELETE FROM user_sessions WHERE session_id=? AND role='customer'").run(previous);
            terminateSessionSockets('nta_customer_session',previous);
          }
          res.setHeader('Set-Cookie',[sessionCookie('nta_customer_session','',0),sessionCookie(registrationCookie,scoped,1)]);
          return res.json({success:true,redirect:'/customer/account-status'});
        }
      }
      if (user?.status === 'pending_activation') {
        return res.status(403).json({
          error: 'Account activation incomplete. Please use the activation link sent to your corporate email to set your password.',
        });
      }

      if (!user || user.status !== 'active' || !user.organization_id || !verifyPassword(password, user.password_hash)) {
        failed('customer', cleanEmail);
        return res.status(401).json({ error: 'Invalid corporate buyer credentials.' });
      }
      succeeded('customer', cleanEmail);
      if (isLegacyPasswordHash(user.password_hash)) {
        db.prepare('UPDATE platform_users SET password_hash = ? WHERE id = ? AND role = ?')
          .run(hashPassword(password), user.id, 'customer');
      }

      // Create corporate session
      const sessionId = replaceCustomerSession(req.headers.cookie, user.id, user.organization_id);
      if (!sessionId) return res.status(401).json({error:'Invalid corporate buyer credentials.'});

      clearRegistrationSession(db,req.headers.cookie);
      res.setHeader('Set-Cookie', [sessionCookie('nta_customer_session',sessionId,7),sessionCookie(registrationCookie,'',0)]);

      res.json({
        success: true,
        message: 'Corporate buyer authenticated.',
        user: {
          id: user.id,
          email: user.email,
          full_name: user.full_name,
          organization_id: user.organization_id,
        },
        redirect: '/customer/dashboard',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Customer Logout
  router.post('/customer/logout', (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const sessionId = cookies['nta_customer_session'];
      if (sessionId) {
        db.prepare("DELETE FROM user_sessions WHERE session_id = ? AND role = 'customer'").run(sessionId);
        terminateSessionSockets('nta_customer_session', sessionId);
      }
      clearRegistrationSession(db,req.headers.cookie);
      res.setHeader('Set-Cookie',[sessionCookie('nta_customer_session','',0),sessionCookie(registrationCookie,'',0)]);
      res.json({ success: true, redirect: '/customer/login' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Check Current Customer Session
  router.get('/customer/me', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const session = validateSession(db, cookies['nta_customer_session'], 'customer');
    if (!session || session.role !== 'customer') {
      return res.status(401).json({ authenticated: false });
    }
    const { sessionId: _sessionId, ...user } = session;
    res.json({ authenticated: true, user });
  });

  // Helper to resolve ctok_ setup token across pending customer team users and organizations
  const resolveCustomerSetupToken = (rawToken: string) => {
    const token = (rawToken || '').trim();
    if (!token) return { kind: 'missing' as const };

    // 1. Check pending corporate buyer team member
    const teamUser = db
      .prepare(`
        SELECT u.*, o.name as org_name
        FROM platform_users u
        LEFT JOIN organizations o ON u.organization_id = o.id
        WHERE u.activation_token = ? AND u.role = 'customer' AND u.status = 'pending_activation'
      `)
      .get(token) as any;

    if (teamUser) {
      const expired =
        teamUser.activation_token_expires_at && new Date() > new Date(teamUser.activation_token_expires_at);
      if (expired) return { kind: 'expired' as const };
      const alreadyActivated = teamUser.status === 'active' && Boolean(teamUser.password_hash);
      return {
        kind: 'team_user' as const,
        alreadyActivated,
        user: teamUser,
        companyName: teamUser.org_name || 'Corporate Buyer Organization',
        email: teamUser.email,
        fullName: teamUser.full_name,
      };
    }

    // 2. Check organization setup_token
    const org = db.prepare('SELECT * FROM organizations WHERE setup_token = ?').get(token) as any;
    if (org) {
      const expired = org.setup_token_expires_at && new Date() > new Date(org.setup_token_expires_at);
      if (expired) return { kind: 'expired' as const };
      const cleanEmail = String(org.email || '').trim().toLowerCase();
      const existingUser = db
        .prepare("SELECT * FROM platform_users WHERE LOWER(email) = LOWER(?) AND role = 'customer'")
        .get(cleanEmail) as any;
      if (existingUser && (existingUser.organization_id !== org.id ||
          !['active','pending_activation'].includes(existingUser.status))) return { kind: 'invalid' as const };
      const alreadyActivated = Boolean(existingUser && existingUser.status === 'active' && existingUser.password_hash);
      return {
        kind: 'organization' as const,
        alreadyActivated,
        org,
        existingUser,
        companyName: org.name,
        email: cleanEmail,
        fullName: existingUser?.full_name || `${org.name} Procurement Lead`,
      };
    }

    return { kind: 'invalid' as const };
  };

  // Validate Customer Account Setup Token
  router.get('/customer/setup-info', (req, res) => {
    try {
      const token = String(req.query.token || '').trim();
      if (!token) {
        return res.status(400).json({ error: 'Activation token is required.' });
      }

      const resolved = resolveCustomerSetupToken(token);
      if (resolved.kind === 'expired') {
        return res.status(403).json({
          error: 'This activation link has expired. Please ask NexTrade Operations to resend your invite.',
        });
      }
      if (resolved.kind === 'invalid' || resolved.kind === 'missing') {
        return res.status(404).json({
          error: 'Invalid or already used activation link. Please sign in or request a fresh invite.',
        });
      }

      if (resolved.alreadyActivated) {
        return res.json({
          valid: true,
          alreadyActivated: true,
          companyName: resolved.companyName,
          email: resolved.email,
        });
      }

      res.json({
        valid: true,
        alreadyActivated: false,
        isTeamMember: resolved.kind === 'team_user',
        companyName: resolved.companyName,
        email: resolved.email,
        fullName: resolved.fullName,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Unable to verify activation link.' });
    }
  });

  // Complete Customer Password Setup & Activate Account
  router.post('/customer/setup-password', (req, res) => {
    try {
      const { token, password, full_name } = req.body;
      const cleanToken = String(token || '').trim();
      if (!cleanToken || !password) {
        return res.status(400).json({ error: 'Activation token and password are required.' });
      }
      const issue=passwordIssue(password);
      if(issue)return res.status(400).json({error:issue});

      const resolved = resolveCustomerSetupToken(cleanToken);
      if (resolved.kind === 'expired') {
        return res.status(403).json({
          error: 'This activation link has expired. Please request a new activation email.',
        });
      }
      if (resolved.kind === 'invalid' || resolved.kind === 'missing') {
        return res.status(404).json({ error: 'Invalid or already used activation token.' });
      }
      if (resolved.alreadyActivated) {
        return res.status(400).json({ error: 'This corporate account is already activated. Please log in.' });
      }

      const cleanFullName = String(full_name || resolved.fullName || resolved.companyName).trim();
      const identity={email:resolved.email,company:resolved.companyName,name:cleanFullName};
      const personalIssue=passwordIssue(password,identity)||passwordIssue(password,{name:resolved.fullName});
      if(personalIssue)return res.status(400).json({error:personalIssue});
      const pwdHash = hashPassword(password);

      const activateTx = db.transaction(() => {
        const current = resolveCustomerSetupToken(cleanToken);
        if ((current.kind !== 'team_user' && current.kind !== 'organization') || current.alreadyActivated ||
            current.kind !== resolved.kind) throw new Error('Activation link is no longer available.');
        if (current.kind === 'team_user') {
          if (!current.user.organization_id) throw new Error('Corporate company is no longer available.');
          const changed = db.prepare(`
            UPDATE platform_users
            SET password_hash = ?, status = 'active', activation_token = NULL, activation_token_expires_at = NULL, full_name = ?
            WHERE id = ? AND status = 'pending_activation' AND activation_token = ?
          `).run(pwdHash, cleanFullName, current.user.id, cleanToken);
          if (!changed.changes) throw new Error('Activation link is no longer available.');

          return {
            userId: current.user.id,
            email: current.email,
            orgId: current.user.organization_id,
            fullName: cleanFullName,
          };
        } else {
          const { org } = current;
          const cleanEmail = current.email;
          const existingAnyRole = db
            .prepare('SELECT * FROM platform_users WHERE LOWER(email) = LOWER(?)')
            .get(cleanEmail) as any;

          let userId: string;
          if (existingAnyRole) {
            if (existingAnyRole.role !== 'customer' || existingAnyRole.organization_id !== org.id) {
              throw new Error('This email is already associated with another account role or organization.');
            }
            userId = existingAnyRole.id;
            db.prepare(`
              UPDATE platform_users
              SET password_hash = ?, status = 'active', full_name = ?, activation_token = NULL, activation_token_expires_at = NULL
              WHERE id = ?
            `).run(pwdHash, cleanFullName, userId);
          } else {
            userId = `usr_${org.id}_${Date.now().toString(36).slice(-4)}`;
            db.prepare(`
              INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name, job_title, phone, status)
              VALUES (?, ?, ?, 'customer', ?, ?, 'Procurement Lead', ?, 'active')
            `).run(userId, cleanEmail, pwdHash, org.id, cleanFullName, org.phone || '');
          }

          db.prepare('UPDATE organizations SET setup_token = NULL, setup_token_expires_at = NULL WHERE id = ?').run(
            org.id
          );

          return {
            userId,
            email: cleanEmail,
            orgId: org.id,
            fullName: cleanFullName,
          };
        }
      });

      const activated = activateTx.immediate();
      const sessionId = replaceCustomerSession(req.headers.cookie, activated.userId, activated.orgId);
      if (!sessionId) return res.status(403).json({error:'This account is unavailable. Contact NexTrade Operations.'});
      clearRegistrationSession(db,req.headers.cookie);
      res.setHeader('Set-Cookie',[sessionCookie('nta_customer_session',sessionId,7),sessionCookie(registrationCookie,'',0)]);

      res.json({
        success: true,
        redirect: '/customer/dashboard',
        message: 'Corporate buyer account activated successfully!',
        user: {
          id: activated.userId,
          email: activated.email,
          organization_id: activated.orgId,
          full_name: activated.fullName,
        },
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Failed to activate corporate buyer account.' });
    }
  });

  // ==========================================
  // REALM 3: SUPPLIER / VENDOR AUTHENTICATION
  // ==========================================

  // Vendor Direct Login (Email + Permanent PIN/Password)
  router.post('/vendor/login', (req, res) => {
    try {
      const { email, pin, password } = req.body;
      const cred = pin || password;

      if (typeof email!=='string'||email.length>254||!email.trim()||!cred||!['string','number'].includes(typeof cred)) {
        return res.status(400).json({ error: 'Please enter your registered supplier email and permanent PIN/Password.' });
      }

      const cleanEmail = String(email).trim().toLowerCase();
      if (blocked('vendor', cleanEmail)) return res.status(429).json({error: 'Too many failed login attempts. Try again in 15 minutes.'});

      // 1. Locate vendor record in master vendors table by email
      const vendor = db
        .prepare('SELECT * FROM vendors WHERE LOWER(email) = ?')
        .get(cleanEmail) as any;

      if (!vendor) {
        failed('vendor', cleanEmail);
        return res.status(401).json({ error: 'Invalid bidder email or PIN/password.' });
      }

      // 2. Validate supplier status & KYC compliance
      if (vendor.approval_revoked) return res.status(403).json({error:'Supplier approval has been revoked. Contact the operations desk.'});
      if (vendor.status === 'unregistered') {
        return res.status(403).json({
          error: 'Supplier onboarding incomplete. Please use the onboarding invitation link sent to your email to complete registration.',
        });
      }

      if (vendor.status === 'pending_approval') {
        return res.status(403).json({
          error: 'Your supplier KYC is currently pending verification by NexTrade Operations Desk. You will be able to log in once approved.',
        });
      }

      if (vendor.status === 'blacklisted') {
        return res.status(403).json({
          error: 'Supplier account suspended. Please contact the compliance desk for assistance.',
        });
      }

      if (!vendor.password_hash) {
        return res.status(403).json({
          error: 'Access PIN not yet configured. Please use your activation link to set your permanent PIN.',
        });
      }

      // 3. Verify PIN/Password
      if (!verifyPassword(String(cred), vendor.password_hash)) {
        failed('vendor', cleanEmail);
        return res.status(401).json({ error: 'Invalid bidder email or PIN/password.' });
      }
      succeeded('vendor', cleanEmail);
      if (isLegacyPasswordHash(vendor.password_hash)) {
        const updated = hashPassword(String(cred));
        db.prepare('UPDATE vendors SET password_hash = ? WHERE id = ?').run(updated, vendor.id);
        vendor.password_hash = updated;
      }

      // A supplier login must never modify a customer's or administrator's credentials.
      const platformIdentity = db.prepare('SELECT id, role FROM platform_users WHERE LOWER(email) = ?')
        .get(cleanEmail) as {id: string; role: string} | undefined;
      if (platformIdentity && (platformIdentity.role !== 'vendor' || platformIdentity.id !== `usr_${vendor.id}`)) {
        return res.status(409).json({ error: 'This email conflicts with a different account. Contact NexTrade Operations.' });
      }
      const uId = `usr_${vendor.id}`;
      db.prepare(`INSERT OR IGNORE INTO platform_users (id, email, password_hash, role, organization_id, full_name)
        VALUES (?, ?, ?, 'vendor', NULL, ?)`)
        .run(uId, cleanEmail, vendor.password_hash, vendor.company_name);
      db.prepare("UPDATE platform_users SET password_hash = ?, full_name = ? WHERE id = ? AND role = 'vendor'")
        .run(vendor.password_hash, vendor.company_name, uId);

      // Create persistent company login. Each login receives a distinct session,
      // allowing a reconnecting employee to recover their own bidding seat.
      const sessionId = createSession(db, uId, 'vendor', vendor.id, 30);

      res.setHeader(
        'Set-Cookie',
        sessionCookie('nta_vendor_session', sessionId, 30, 'Lax')
      );

      // Preserve the auction destination after supplier PIN authentication.
      const next = parseCookies(req.headers.cookie)['nta_vendor_next'];
      const redirect = vendorReturnPath(next) ?? '/vendor/dashboard';
      res.append('Set-Cookie', sessionCookie('nta_vendor_next', '', 0));
      res.json({
        success: true,
        message: 'Supplier authentication successful.',
        vendor: {
          id: vendor.id,
          companyName: vendor.company_name,
          email: vendor.email,
        },
        redirect,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Vendor Logout
  router.post('/vendor/logout', (req, res) => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const sessionId = cookies['nta_vendor_session'];
      if (sessionId) {
        db.prepare("DELETE FROM user_sessions WHERE session_id = ? AND role = 'vendor'").run(sessionId);
        terminateSessionSockets('nta_vendor_session', sessionId);
        releaseDisconnectedVendorSeats(io,sessionId);
      }
      res.setHeader('Set-Cookie', sessionCookie('nta_vendor_session', '', 0));
      res.append('Set-Cookie', sessionCookie('nta_vendor_next','',0));
      res.json({ success: true, redirect: '/vendor/login' });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Check Current Vendor Session
  router.get('/vendor/me', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const session = validateSession(db, cookies['nta_vendor_session'], 'vendor');
    if (!session || session.role !== 'vendor') {
      return res.status(401).json({ authenticated: false });
    }

    const vendorId = session.organizationId || session.userId;
    const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendorId) as any;

    res.json({
      authenticated: true,
      vendor: {
        id: vendorId,
        companyName: vendor?.company_name || session.fullName,
        email: session.email,
        contactPerson: vendor?.contact_person || 'Representative',
        phone: vendor?.phone,
        gstin: vendor?.gstin,
        pan: vendor?.pan,
      },
    });
  });

  return router;
}
