import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import Database from 'better-sqlite3';

const LEGACY_SALT = 'nta_enterprise_auth_salt_2026';
const PASSWORD_FORMAT = 'scrypt-v2';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: 'admin' | 'customer' | 'vendor';
  organization_id?: string;
  full_name: string;
}

export interface UserSession {
  sessionId: string;
  userId: string;
  role: string;
  organizationId?: string;
  email: string;
  fullName: string;
  managedEmployee?: boolean;
}

/** Create independently salted scrypt hashes, while accepting legacy hashes for safe migration. */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(24).toString('hex');
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${PASSWORD_FORMAT}$${salt}$${digest}`;
}

export function isLegacyPasswordHash(hash: string): boolean {
  return /^[0-9a-f]{128}$/i.test(hash || '');
}

export function verifyPassword(password: string, hash: string): boolean {
  try {
    if (!password || !hash || typeof hash !== 'string') return false;
    let expected: Buffer;
    let actual: Buffer;
    if (isLegacyPasswordHash(hash)) {
      expected = Buffer.from(hash, 'hex');
      actual = crypto.scryptSync(password, LEGACY_SALT, 64);
    } else {
      const parts = hash.split('$');
      if (parts.length !== 3 || parts[0] !== PASSWORD_FORMAT ||
          !/^[0-9a-f]{48}$/i.test(parts[1]) || !/^[0-9a-f]{128}$/i.test(parts[2])) return false;
      expected = Buffer.from(parts[2], 'hex');
      actual = crypto.scryptSync(password, parts[1], 64);
    }
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}

export function sessionCookie(name: string, value: string, days: number, sameSite: 'Lax' | 'Strict' = 'Lax'): string {
  const secure = (process.env.APP_BASE_URL || '').startsWith('https://') || process.env.NODE_ENV === 'production';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${Math.max(0, Math.floor(days * 86400))}${secure ? '; Secure' : ''}`;
}

/**
 * Lightweight native cookie parser (No external npm dependencies)
 */
export function parseCookies(header?: string): Record<string, string> {
  const list: Record<string, string> = Object.create(null);
  if (!header) return list;
  header.split(';').forEach((cookie) => {
    const parts = cookie.split('=');
    if (parts.length >= 2) {
      const name = parts[0].trim();
      if (!name || Object.prototype.hasOwnProperty.call(list, name)) return;
      try { list[name] = decodeURIComponent(parts.slice(1).join('=').trim()); } catch { /* Ignore malformed cookie, not the entire request. */ }
    }
  });
  return list;
}

/**
 * Creates and stores a cryptographically secure session
 */
export function createSession(
  db: Database.Database,
  userId: string,
  role: string,
  organizationId?: string,
  durationDays: number = 7
): string {
  const sessionId = `nta_sess_${crypto.randomBytes(32).toString('hex')}`;
  const expiresAt = new Date(Date.now() + durationDays * 24 * 3600 * 1000).toISOString();

  db.prepare(`
    INSERT INTO user_sessions (session_id, user_id, role, organization_id, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(sessionId, userId, role, organizationId || null, expiresAt);

  return sessionId;
}

// Reuse compiled SQL across socket and HTTP checks, never the result of a check.
const sessionLookups=new WeakMap<Database.Database,Database.Statement>();
const vendorLookups=new WeakMap<Database.Database,Database.Statement>();

export function validateSession(db: Database.Database, sessionId?: string, expectedRole?: string): UserSession | null {
  if (!sessionId) return null;

  try {
    let lookup=sessionLookups.get(db);
    if(!lookup){
      lookup=db.prepare(`
        SELECT s.session_id, s.user_id, s.role, s.organization_id, s.expires_at,
               u.email, u.full_name, u.managed_employee
        FROM user_sessions s
        JOIN platform_users u ON s.user_id = u.id
        WHERE s.session_id = ? AND datetime(s.expires_at) > datetime('now') AND u.role = s.role
          AND COALESCE(u.status, 'active') = 'active'
          AND (s.role <> 'customer' OR (u.status = 'active' AND s.organization_id = u.organization_id))
      `);
      sessionLookups.set(db,lookup);
    }
    const row=lookup.get(sessionId) as any;

    if (!row) return null;
    if (expectedRole && row.role !== expectedRole) return null;
    // A supplier's PIN session must not remain an authorization credential
    // after operations revoke their KYC approval or deactivate the company.
    if (row.role === 'vendor') {
      if(!row.organization_id) return null;
      let eligible=vendorLookups.get(db);
      if(!eligible){
        eligible=db.prepare(`SELECT 1 FROM vendors
          WHERE id = ? AND status = 'approved' AND approval_revoked = 0 AND password_hash IS NOT NULL AND password_hash != ''`);
        vendorLookups.set(db,eligible);
      }
      if (!eligible.get(row.organization_id)) return null;
    }

    return {
      sessionId: row.session_id,
      userId: row.user_id,
      role: row.role,
      organizationId: row.organization_id,
      email: row.email,
      fullName: row.full_name,
      ...(row.role === 'customer' ? {managedEmployee:Boolean(row.managed_employee)} : {}),
    };
  } catch (e) {
    return null;
  }
}

/**
 * Returns the number of configured administrator accounts in platform_users.
 */
export function getAdminCount(db: Database.Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM platform_users WHERE role = 'admin'")
    .get() as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

/**
 * Atomically creates the very first administrator account when none exist yet.
 * Throws if an administrator already exists so restarts/races cannot add another.
 */
export function createInitialAdmin(
  db: Database.Database,
  input: { email: string; password: string; fullName?: string }
): { id: string; email: string; fullName: string } {
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const rawPassword = String(input.password || '');
  const cleanFullName = String(input.fullName || '').trim() || 'Superadmin';

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('A valid administrator email address is required.');
  }
  if (rawPassword.length < 8) {
    throw new Error('Administrator password must be at least 8 characters long.');
  }

  const tx = db.transaction(() => {
    if (getAdminCount(db) > 0) {
      const err: any = new Error('Initial administrator account is already configured.');
      err.statusCode = 403;
      throw err;
    }

    const existingEmail = db
      .prepare('SELECT id FROM platform_users WHERE LOWER(email) = LOWER(?)')
      .get(cleanEmail) as { id: string } | undefined;
    if (existingEmail) {
      const err: any = new Error(`A user account with email ${cleanEmail} already exists.`);
      err.statusCode = 409;
      throw err;
    }

    const id = `usr_admin_${crypto.randomBytes(6).toString('hex')}`;
    const passwordHash = hashPassword(rawPassword);

    db.prepare(`
      INSERT INTO platform_users (id, email, password_hash, role, organization_id, full_name, status)
      VALUES (?, ?, ?, 'admin', NULL, ?, 'active')
    `).run(id, cleanEmail, passwordHash, cleanFullName);

    return { id, email: cleanEmail, fullName: cleanFullName };
  });

  return tx();
}

/**
 * First-boot administrator bootstrap.
 * Only inspects empty-admin state (`COUNT(*) WHERE role = 'admin' === 0`):
 *  - If any admin already exists, this is a no-op across all subsequent restarts.
 *  - If 0 admins exist and ADMIN_INITIAL_EMAIL + ADMIN_INITIAL_PASSWORD are set in env,
 *    creates that single admin once.
 *  - Otherwise leaves setup open for the one-time /admin/setup browser wizard.
 */
export function bootstrapInitialAdmin(db: Database.Database): {
  created: boolean;
  needsSetup: boolean;
  email?: string;
} {
  if (getAdminCount(db) > 0) {
    return { created: false, needsSetup: false };
  }

  const envEmail = process.env.ADMIN_INITIAL_EMAIL?.trim();
  const envPassword = process.env.ADMIN_INITIAL_PASSWORD;
  const envFullName = process.env.ADMIN_INITIAL_NAME?.trim();

  if (envEmail && envPassword) {
    const created = createInitialAdmin(db, {
      email: envEmail,
      password: envPassword,
      fullName: envFullName,
    });
    return { created: true, needsSetup: false, email: created.email };
  }

  return { created: false, needsSetup: true };
}

/**
 * Middleware: Enforces strict isolation for the Admin Realm (/admin/* and /api/admin/*)
 */
export function requireAdminAuth(db: Database.Database) {
  return (req: Request, res: Response, next: NextFunction) => {

    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    let sessionId = cookies['nta_admin_session'];

    if (!sessionId && authHeader?.startsWith('Bearer ')) {
      sessionId = authHeader.substring(7).trim();
    }

    const session = validateSession(db, sessionId, 'admin');
    if (!session || session.role !== 'admin') {
      const isApiRequest =
        (req.originalUrl && req.originalUrl.includes('/api/')) ||
        (req.baseUrl && req.baseUrl.includes('/api')) ||
        req.path.startsWith('/api/') ||
        Boolean(req.xhr) ||
        Boolean(req.headers.accept?.includes('application/json'));

      if (isApiRequest) {
        return res.status(401).json({
          error: 'Unauthorized: Admin authentication required to access NexTrade operational resources.',
        });
      }
      return res.redirect('/admin/login');
    }

    (req as any).adminUser = session;
    next();
  };
}

/**
 * Middleware: Enforces strict tenant isolation for Corporate Customers (/customer/* and /api/customer/*)
 */
export function requireCustomerAuth(db: Database.Database) {
  return (req: Request, res: Response, next: NextFunction) => {

    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    let sessionId = cookies['nta_customer_session'];

    if (!sessionId && authHeader?.startsWith('Bearer ')) {
      sessionId = authHeader.substring(7).trim();
    }

    const session = validateSession(db, sessionId, 'customer');
    if (!session || session.role !== 'customer') {
      const isApiRequest =
        (req.originalUrl && req.originalUrl.includes('/api/')) ||
        (req.baseUrl && req.baseUrl.includes('/api')) ||
        req.path.startsWith('/api/') ||
        Boolean(req.xhr) ||
        Boolean(req.headers.accept?.includes('application/json'));

      if (isApiRequest) {
        return res.status(401).json({
          error: 'Unauthorized: Corporate buyer authentication required.',
        });
      }
      const target=req.originalUrl.split('?')[0];
      if(/^\/customer\/auctions\/[A-Za-z0-9_-]+$/.test(target)) return res.redirect('/customer/login?auction='+target.split('/').pop());
      return res.redirect('/customer/login');
    }

    (req as any).customerOrgId = session.organizationId;
    (req as any).customerUser = session;
    next();
  };
}

/**
 * Middleware: Enforces vendor company authentication for Supplier Hub (/vendor/* and /api/vendor/*)
 */
export function requireVendorAuth(db: Database.Database) {
  return (req: Request, res: Response, next: NextFunction) => {
    const cookies = parseCookies(req.headers.cookie);
    const authHeader = req.headers.authorization;
    let sessionId = cookies['nta_vendor_session'];

    if (!sessionId && authHeader?.startsWith('Bearer ')) {
      sessionId = authHeader.substring(7).trim();
    }

    const session = validateSession(db, sessionId, 'vendor');
    if (!session || session.role !== 'vendor') {
      const isApiRequest =
        (req.originalUrl && req.originalUrl.includes('/api/')) ||
        (req.baseUrl && req.baseUrl.includes('/api')) ||
        req.path.startsWith('/api/') ||
        Boolean(req.xhr) ||
        Boolean(req.headers.accept?.includes('application/json'));

      if (isApiRequest) {
        return res.status(401).json({
          error: 'Unauthorized: Supplier authentication required to access Supplier Hub.',
        });
      }
      return res.redirect('/vendor/login');
    }

    (req as any).vendorId = session.organizationId || session.userId;
    (req as any).vendorUser = session;
    next();
  };
}
