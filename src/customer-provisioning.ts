import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {generateMagicToken} from './magic-link.js';

export class ProvisioningError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export function fields(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key=>!allowed.includes(key))) throw new ProvisioningError('Request contains unsupported fields.');
  return body as Record<string, unknown>;
}

export function textField(value: unknown, label: string, limit: number, required = true): string {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
    throw new ProvisioningError(`Enter a valid ${label} (up to ${limit} characters).`);
  return value.trim();
}

export function emailField(value: unknown): string {
  const email = textField(value,'email address',254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ProvisioningError('Enter a valid email address.');
  return email;
}

export function activationUrl(token: string): string {
  const base = (process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  return `${base}/customer/setup-password?token=${encodeURIComponent(token)}`;
}

function activation() {
  return { token:'ctok_'+generateMagicToken(), expiresAt:new Date(Date.now()+14*86400000).toISOString() };
}

export function emailInUse(db: Database.Database, email: string): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM platform_users WHERE LOWER(email)=?
    UNION ALL SELECT 1 FROM organizations WHERE LOWER(email)=?
    UNION ALL SELECT 1 FROM vendors WHERE LOWER(email)=? LIMIT 1`).get(email,email,email));
}

// Called by write transactions so email reservation and provisioning are atomic.
export function provisionCompany(db: Database.Database, input: {
  name:string; email:string; gstin?:string; phone?:string; shortCode?:string;
}) {
  if (emailInUse(db,input.email)) throw new ProvisioningError('That email already belongs to an account.');
  if (input.gstin && db.prepare('SELECT 1 FROM organizations WHERE UPPER(gstin)=?').get(input.gstin))
    throw new ProvisioningError('That GSTIN is already in the company directory.',409);
  const slug=(input.shortCode || input.name).toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8)||'corp';
  const base='org_'+slug;
  const id=db.prepare('SELECT 1 FROM organizations WHERE id=?').get(base)?base+'_'+randomUUID().slice(0,12):base;
  const {token,expiresAt}=activation();
  db.prepare(`INSERT INTO organizations(id,name,gstin,email,phone,setup_token,setup_token_expires_at)
    VALUES (?,?,?,?,?,?,?)`).run(id,input.name,input.gstin||null,input.email,input.phone||null,token,expiresAt);
  return {id,name:input.name,gstin:input.gstin||null,email:input.email,phone:input.phone||null,
    setup_token:token,setup_token_expires_at:expiresAt,account_status:'pending_activation'};
}

export function provisionEmployee(db: Database.Database, companyId: string, input: {full_name:string;email:string;phone?:string}) {
  const company=db.prepare('SELECT id,name FROM organizations WHERE id=?').get(companyId) as {id:string;name:string}|undefined;
  if (!company) throw new ProvisioningError('Select an existing company.',404);
  if (emailInUse(db,input.email)) throw new ProvisioningError('That email already belongs to an account.',409);
  const id='usr_team_'+randomUUID();
  const {token,expiresAt}=activation();
  db.prepare(`INSERT INTO platform_users(id,email,password_hash,role,organization_id,full_name,phone,status,
    activation_token,activation_token_expires_at,managed_employee)
    VALUES (?,?,'','customer',?,?,?,'pending_activation',?,?,1)`)
    .run(id,input.email,companyId,input.full_name,input.phone||'',token,expiresAt);
  return {id,company,token,expiresAt,...input,status:'pending_activation'};
}
