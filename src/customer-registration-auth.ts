import { createHash, randomBytes } from 'node:crypto';
import type Database from 'better-sqlite3';
import { parseCookies, verifyPassword } from './auth.js';
import { ProvisioningError } from './customer-provisioning.js';
import { sendEmail } from './email-service.js';

export const registrationCookie = 'nta_registration_session';
const day = 86400000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

export function findRegistrationSession(db: Database.Database, header?: string) {
  const token = parseCookies(header)[registrationCookie];
  if (!token || !/^[\w-]{43}$/.test(token)) return undefined;
  return db.prepare(`SELECT r.id,r.email,r.status,c.verified_at,c.user_id,u.status AS user_status
    FROM customer_registration_sessions s JOIN customer_registration_credentials c ON c.request_id=s.request_id
    JOIN customer_registration_requests r ON r.id=c.request_id LEFT JOIN platform_users u ON u.id=c.user_id
    WHERE s.digest=? AND s.expires_at>?`).get(digest(token), Date.now()) as
    {id:string;email:string;status:string;verified_at:string|null;user_id:string|null;user_status:string|null}|undefined;
}

export function clearRegistrationSession(db: Database.Database, header?: string) {
  const token = parseCookies(header)[registrationCookie];
  if (token) db.prepare('DELETE FROM customer_registration_sessions WHERE digest=?').run(digest(token));
}

export function registrationLogin(db: Database.Database, email: string, password: string, header?: string) {
  const row = db.prepare(`SELECT r.id,COALESCE(c.password_hash,u.password_hash) AS hash,u.status AS user_status
    FROM customer_registration_requests r JOIN customer_registration_credentials c ON c.request_id=r.id
    LEFT JOIN platform_users u ON u.id=c.user_id WHERE r.email=?
    ORDER BY (r.status='pending') DESC,r.created_at DESC,r.rowid DESC LIMIT 1`).get(email) as
    {id:string;hash:string|null;user_status:string|null}|undefined;
  if (!row?.hash || row.user_status==='active' || row.user_status==='deactivated' || !verifyPassword(password,row.hash)) return;
  const token = newToken();
  db.transaction(() => {
    clearRegistrationSession(db,header);
    db.prepare('DELETE FROM customer_registration_sessions WHERE expires_at<=?').run(Date.now());
    db.prepare('INSERT INTO customer_registration_sessions VALUES (?,?,?)').run(digest(token),row.id,Date.now()+day);
  }).immediate();
  return token;
}

export function issueRegistrationVerification(db: Database.Database, id: string) {
  const token = newToken();
  const now = Date.now();
  const updated = db.prepare(`UPDATE customer_registration_credentials
    SET verification_digest=?,verification_expires_at=?,resend_after=?
    WHERE request_id=? AND verified_at IS NULL AND resend_after<=?`).run(digest(token),now+day,now+60000,id,now);
  return updated.changes ? token : undefined;
}

export function verifyRegistrationEmail(db: Database.Database, id: string, token: unknown) {
  if (typeof token!=='string' || !/^[\w-]{43}$/.test(token)) throw new ProvisioningError('Invalid or expired verification link.');
  db.transaction(() => {
    const updated = db.prepare(`UPDATE customer_registration_credentials SET verified_at=CURRENT_TIMESTAMP,
      verification_digest=NULL,verification_expires_at=NULL
      WHERE request_id=? AND verification_digest=? AND verification_expires_at>? AND verified_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM platform_users u WHERE u.id=customer_registration_credentials.user_id AND u.status='deactivated')
      AND EXISTS (SELECT 1 FROM customer_registration_requests r WHERE r.id=request_id AND r.status<>'rejected')`)
      .run(id,digest(token),Date.now());
    if (!updated.changes) throw new ProvisioningError('Invalid, expired or already used verification link.');
    db.prepare(`UPDATE platform_users SET status='active' WHERE status='pending_registration'
      AND id=(SELECT user_id FROM customer_registration_credentials WHERE request_id=?)`).run(id);
  }).immediate();
}

export async function sendRegistrationVerification(email: string, token: string) {
  if (process.env.NODE_ENV==='production' && !(process.env.SMTP_USER && process.env.SMTP_PASS) && !process.env.RESEND_API_KEY) {
    return {success:false,error:'Verification email delivery is unavailable.'};
  }
  const base = (process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
  const url = `${base}/customer/verify-email#${token}`;
  return sendEmail({to:email,subject:'Verify your NexTrade Auctions email',html:`<p>Sign in with your registration password, then confirm your email address.</p><p><a href="${url}">Verify email address</a></p><p>This link expires in 24 hours. If you did not request a buyer account, ignore this message.</p>`});
}
