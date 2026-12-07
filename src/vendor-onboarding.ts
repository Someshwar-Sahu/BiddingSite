import { parseUtcTimestamp } from './auction-repository.js';
import Database from 'better-sqlite3';
import { generateMagicToken } from './magic-link.js';
import { sendSupplierOnboardingInviteEmail } from './email-service.js';
import { validateGSTIN, validatePAN } from './compliance-validator.js';

export interface PendingOnboardingInvite {
  vendorId: string;
  email: string;
  companyName: string;
  onboardingType: 'full' | 'pin_only';
  token: string;
}

/**
 * Safely parses `vendors.token_history` whether stored as a JSON array or comma-separated string.
 */
export function parseTokenHistory(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((t) => String(t).trim()).filter(Boolean);
      }
    } catch {
      // Fallback to CSV parsing below
    }
  }

  return trimmed
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Appends a token to `token_history` using canonical JSON array storage with exact deduplication.
 */
export function appendTokenHistory(existingRaw: string | null | undefined, tokenToAdd?: string | null): string | null {
  const history = parseTokenHistory(existingRaw);
  const candidate = tokenToAdd?.trim();
  if (candidate && !history.includes(candidate)) {
    history.push(candidate);
  }
  return history.length > 0 ? JSON.stringify(history) : null;
}

/** A generated address is an internal placeholder, never a verified supplier email. */
export function isPlaceholderVendorEmail(email: string | null | undefined): boolean {
  return String(email || '').toLowerCase().endsWith('@vendor.nextradeauctions.com');
}

/** Check format and consistency before allowing pre-verified/PIN-only onboarding. */
export function hasVerifiedLegalDetails(vendor: {
  email?: string | null; contact_person?: string | null; phone?: string | null; gstin?: string | null; pan?: string | null;
}): boolean {
  if (!vendor.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(vendor.email) || isPlaceholderVendorEmail(vendor.email)) return false;
  const contact = String(vendor.contact_person || '').trim();
  const phone = String(vendor.phone || '').trim();
  const gstin = String(vendor.gstin || '').trim().toUpperCase();
  const pan = String(vendor.pan || '').trim().toUpperCase();
  return Boolean(contact && contact !== 'Representative' && phone && phone !== 'N/A' &&
    validateGSTIN(gstin).isValid && validatePAN(pan).isValid &&
    gstin.slice(2, 12) === pan);
}

/**
 * Only the current, non-expired onboarding token or an active auction invite may
 * authorize onboarding. Token history is audit-only: old links are never reusable.
 */
export function findVendorByOnboardingToken(
  db: Database.Database,
  rawToken: string
): { vendor: any | null; matchedVia?: 'onboarding_token' | 'auction_invite'; expired?: boolean } {
  const token = (rawToken || '').trim();
  if (!token) return { vendor: null };

  const directVendor = db.prepare('SELECT * FROM vendors WHERE onboarding_token = ?').get(token) as any;
  if (directVendor) {
    const expiry = parseUtcTimestamp(directVendor.onboarding_token_expires_at || '').getTime();
    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      return { vendor: null, matchedVia: 'onboarding_token', expired: true };
    }
    return { vendor: directVendor, matchedVia: 'onboarding_token' };
  }

  const invite = db.prepare(`
    SELECT vendor_id, expires_at FROM auction_invites
    WHERE token = ? AND is_revoked = 0 AND role = 'vendor'
  `).get(token) as any;
  if (invite?.vendor_id) {
    const expiry = parseUtcTimestamp(invite.expires_at || '').getTime();
    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      return { vendor: null, matchedVia: 'auction_invite', expired: true };
    }
    const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(invite.vendor_id) as any;
    if (vendor) return { vendor, matchedVia: 'auction_invite' };
  }
  return { vendor: null };
}

export function resolveOnboardingType(vendor: any): 'full' | 'pin_only' {
  // Even a previously flagged 'approved' supplier must complete KYC if the
  // legal information is invalid or the email is only a generated placeholder.
  if (!hasVerifiedLegalDetails(vendor)) return 'full';
  if (vendor.status === 'approved') return 'pin_only';
  if (vendor.onboarding_type === 'full') return 'full';
  return 'pin_only';
}

export function buildVendorOnboardingUrl(onboardingType: 'full' | 'pin_only', token: string, baseUrl?: string): string {
  const cleanBase = (baseUrl || process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(
    /\/+$/,
    ''
  );
  return onboardingType === 'pin_only'
    ? `${cleanBase}/vendor/setup-pin?token=${token}`
    : `${cleanBase}/vendor/onboard?token=${token}`;
}

export interface UpsertVendorInput {
  vendorId?: string;
  companyId?: string;
  company_name?: string;
  contact_person?: string;
  email: string;
  phone?: string;
  gstin?: string | null;
  pan?: string | null;
  address?: string | null;
}

/**
 * Synchronously creates or updates a supplier, ensures a valid onboarding token if PIN is not configured,
 * and links the supplier to a corporate client pool when `companyId` is provided.
 */
export function upsertAndLinkVendor(
  db: Database.Database,
  input: UpsertVendorInput
): { vendor: any; pendingInvite: PendingOnboardingInvite | null } {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanCompany = (input.company_name || cleanEmail.split('@')[0]).trim();
  const cleanContact = input.contact_person?.trim() || 'Representative';
  const cleanPhone = input.phone?.trim() || 'N/A';
  const rawGstin = input.gstin ? input.gstin.trim().toUpperCase() : null;
  const rawPan = input.pan ? input.pan.trim().toUpperCase() : null;
  const rawAddress = input.address ? input.address.trim() : null;

  const hasFullLegal = hasVerifiedLegalDetails({ email: cleanEmail, contact_person: cleanContact, phone: cleanPhone, gstin: rawGstin, pan: rawPan });
  const defaultOnboardingType: 'full' | 'pin_only' = hasFullLegal ? 'pin_only' : 'full';
  const initialStatus = hasFullLegal ? 'approved' : 'unregistered';
  const tokenExpiry = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  let vendor: any = null;
  if (input.vendorId) {
    vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(input.vendorId);
  }
  if (!vendor) {
    vendor = db.prepare('SELECT * FROM vendors WHERE LOWER(email) = LOWER(?)').get(cleanEmail);
  }

  if (!vendor) {
    const vId = `vnd_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const token = `vtok_${generateMagicToken()}`;
    db.prepare(`
      INSERT INTO vendors (
        id, company_name, contact_person, email, phone, gstin, pan, address,
        onboarding_token, onboarding_type, onboarding_token_expires_at, status
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      vId,
      cleanCompany,
      cleanContact,
      cleanEmail,
      cleanPhone,
      rawGstin,
      rawPan,
      rawAddress,
      token,
      defaultOnboardingType,
      tokenExpiry,
      initialStatus
    );
    vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vId) as any;
  } else {
    const effectiveContact =
      cleanContact !== 'Representative' && (vendor.contact_person === 'Representative' || !vendor.contact_person)
        ? cleanContact
        : vendor.contact_person;
    const effectivePhone =
      cleanPhone !== 'N/A' && (!vendor.phone || vendor.phone === 'N/A' || vendor.phone === '9999999999')
        ? cleanPhone
        : vendor.phone;
    const effectiveGstin = vendor.gstin || rawGstin;
    const effectivePan = vendor.pan || rawPan;
    const effectiveAddress = vendor.address || rawAddress;
    const effectiveCompany =
      input.company_name && (!vendor.company_name || vendor.company_name.includes('@'))
        ? cleanCompany
        : vendor.company_name;

    const nowHasFull = hasVerifiedLegalDetails({ email: vendor.email, contact_person: effectiveContact, phone: effectivePhone, gstin: effectiveGstin, pan: effectivePan });
    const updatedOnboardingType: 'full' | 'pin_only' =
      vendor.status === 'approved' || nowHasFull ? 'pin_only' : 'full';
    const updatedStatus =
      vendor.status === 'unregistered' && !vendor.approval_revoked && !vendor.password_hash && nowHasFull ? 'approved' : vendor.status;

    let activeToken = vendor.onboarding_token as string | null;
    let activeExpiry = vendor.onboarding_token_expires_at as string | null;
    let updatedHistory = vendor.token_history as string | null;

    if (!vendor.password_hash && !vendor.approval_revoked && vendor.status !== 'blacklisted') {
      const tokenMissingOrExpired =
        !activeToken || !Number.isFinite(parseUtcTimestamp(activeExpiry || '').getTime()) || parseUtcTimestamp(activeExpiry || '').getTime() <= Date.now();
      if (tokenMissingOrExpired) {
        // Store old tokens for audit only; they no longer authorize onboarding.
        if (activeToken) updatedHistory = appendTokenHistory(updatedHistory, activeToken);
        activeToken = `vtok_${generateMagicToken()}`;
        activeExpiry = tokenExpiry;
      }
    }

    db.prepare(`
      UPDATE vendors
      SET company_name = ?,
          contact_person = ?,
          phone = ?,
          gstin = ?,
          pan = ?,
          address = ?,
          onboarding_token = ?,
          onboarding_type = ?,
          onboarding_token_expires_at = ?,
          token_history = ?,
          status = ?
      WHERE id = ?
    `).run(
      effectiveCompany,
      effectiveContact,
      effectivePhone,
      effectiveGstin,
      effectivePan,
      effectiveAddress,
      activeToken,
      updatedOnboardingType,
      activeExpiry,
      updatedHistory,
      updatedStatus,
      vendor.id
    );
    vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendor.id) as any;
  }

  if (input.companyId) {
    db.prepare('INSERT OR IGNORE INTO company_vendors (company_id, vendor_id) VALUES (?, ?)').run(
      input.companyId,
      vendor.id
    );
  }

  const needsOnboardingEmail =
    !vendor.password_hash && !vendor.approval_revoked &&
    vendor.status !== 'blacklisted' &&
    vendor.status !== 'pending_approval' &&
    Boolean(vendor.onboarding_token) &&
    !isPlaceholderVendorEmail(vendor.email);

  const pendingInvite: PendingOnboardingInvite | null = needsOnboardingEmail
    ? {
        vendorId: vendor.id,
        email: vendor.email,
        companyName: vendor.company_name,
        onboardingType: resolveOnboardingType(vendor),
        token: vendor.onboarding_token,
      }
    : null;

  return { vendor, pendingInvite };
}

/**
 * Dispatches onboarding / PIN activation emails for provisioned suppliers.
 */
export async function dispatchVendorOnboardingEmails(invites: PendingOnboardingInvite[]): Promise<void> {
  const seen = new Set<string>();
  for (const inv of invites) {
    if (!inv.email || !inv.token || seen.has(inv.email.toLowerCase())) continue;
    seen.add(inv.email.toLowerCase());
    const url = buildVendorOnboardingUrl(inv.onboardingType, inv.token);
    try {
      await sendSupplierOnboardingInviteEmail(inv.email, inv.companyName, url, inv.onboardingType);
    } catch (err) {
      console.error(`Failed to send supplier onboarding invite to ${inv.email}:`, err);
    }
  }
}

