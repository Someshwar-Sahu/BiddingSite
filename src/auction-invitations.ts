import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { generateMagicToken } from './magic-link.js';
import { parseUtcTimestamp } from './auction-repository.js';
import { mayUseOperationalInvitations } from './billing/auction-finance.js';
import { buildAccessUrl } from './magic-link.js';
import { sendAuctionInvitationEmail,sendEmail } from './email-service.js';
import { isPlaceholderVendorEmail } from './vendor-onboarding.js';

export function auctionInviteExpiry(db: Database.Database, auctionId: string): string {
  const auction = db.prepare('SELECT current_end, scheduled_end FROM auctions WHERE id = ?')
    .get(auctionId) as { current_end: string; scheduled_end: string } | undefined;
  if (!auction) throw new Error('Auction not found for invitation.');
  const end = parseUtcTimestamp(auction.current_end || auction.scheduled_end).getTime();
  if (!Number.isFinite(end)) throw new Error('Auction has an invalid end time.');
  return new Date(Math.max(Date.now() + 7 * 86400_000, end + 86400_000)).toISOString();
}

export function refreshActiveInvitations(db: Database.Database, auctionId: string) {
  db.prepare(`UPDATE auction_invites SET expires_at=? WHERE auction_id=? AND is_revoked=0
    AND julianday(expires_at)>julianday('now')`).run(auctionInviteExpiry(db, auctionId), auctionId);
}

export function issueAuctionInvitation(db: Database.Database, auctionId: string, role: string, vendorId: string | null) {
  return db.transaction(() => {
    if (!mayUseOperationalInvitations(db,auctionId)) throw new Error('Complete financial authorization before issuing invitations.');
    const expiry = auctionInviteExpiry(db, auctionId);
    const scope = 'auction_id=? AND role=? AND vendor_id IS ? AND is_revoked=0';
    const args = [auctionId, role, vendorId];
    const existing = db.prepare(`SELECT token FROM auction_invites WHERE ${scope}
      AND julianday(expires_at)>julianday('now') ORDER BY created_at DESC,id DESC LIMIT 1`).get(...args) as {token:string} | undefined;
    if (existing) {
      db.prepare('UPDATE auction_invites SET expires_at=? WHERE token=?').run(expiry, existing.token);
      return { token: existing.token, created: false };
    }
    db.prepare(`UPDATE auction_invites SET is_revoked=1 WHERE ${scope}`).run(...args);
    const token = generateMagicToken();
    db.prepare(`INSERT INTO auction_invites(id,auction_id,role,vendor_id,token,expires_at) VALUES(?,?,?,?,?,?)`)
      .run('inv_'+randomUUID(), ...args, token, expiry);
    return { token, created: true };
  }).immediate();
}

export function scheduleOperationalInvitations(db:Database.Database,id:string) {
  db.transaction(()=>{
    const row=db.prepare('SELECT status,scheduled_start FROM auctions WHERE id=?').get(id) as
      {status:string;scheduled_start:string}|undefined;
    if (!row||!['scheduled','live','extended'].includes(row.status)) return;
    if (!mayUseOperationalInvitations(db,id)) {
      if (db.prepare("SELECT 1 FROM billing_auction_holds WHERE auction_id=? AND schedule=? AND reason='missed'").get(id,row.scheduled_start))
        db.prepare(`INSERT OR IGNORE INTO billing_vendor_delivery(auction_id,vendor_id,event,schedule,next_attempt)
          SELECT ?,vendor_id,'postponed',?,? FROM auction_invites WHERE auction_id=? AND role='vendor' AND is_revoked=0 AND vendor_id IS NOT NULL`)
          .run(id,row.scheduled_start,Date.now(),id);
      return;
    }
    const selected=db.prepare(`SELECT s.vendor_id FROM billing_financial_vendor_assignments s JOIN vendors v ON v.id=s.vendor_id
      WHERE s.auction_id=? AND v.status<>'blacklisted' AND coalesce(v.approval_revoked,0)=0`).pluck().all(id) as string[];
    for (const vendor of selected) {
      issueAuctionInvitation(db,id,'vendor',vendor);
      db.prepare(`INSERT OR IGNORE INTO billing_vendor_delivery(auction_id,vendor_id,event,schedule,next_attempt)
        VALUES (?,?,'invitation',?,?)`).run(id,vendor,row.scheduled_start,Date.now());
    }
  }).immediate();
}

export async function deliverOperationalInvitation(db:Database.Database) {
  const now=Date.now(),claim=randomUUID();
  const job=db.transaction(()=>{
    const rows=db.prepare(`SELECT q.*,a.title,a.status,a.scheduled_start,v.email,v.company_name,
      (SELECT i.token FROM auction_invites i WHERE i.auction_id=q.auction_id AND i.vendor_id=q.vendor_id
        AND i.role='vendor' AND i.is_revoked=0 AND julianday(i.expires_at)>julianday('now') ORDER BY i.rowid DESC LIMIT 1) AS token
      FROM billing_vendor_delivery q JOIN auctions a ON a.id=q.auction_id JOIN vendors v ON v.id=q.vendor_id
      WHERE q.sent_at IS NULL AND q.next_attempt<=? AND v.status='approved' AND v.password_hash<>''
      AND coalesce(v.approval_revoked,0)=0 ORDER BY q.next_attempt,q.rowid LIMIT 25`).all(now) as Array<{
        auction_id:string;vendor_id:string;event:'invitation'|'postponed';schedule:string;attempt:number;title:string;
        status:string;scheduled_start:string;email:string;company_name:string;token:string|null}>;
    const update=db.prepare(`UPDATE billing_vendor_delivery SET claim=?,next_attempt=?,attempt=attempt+1
      WHERE auction_id=? AND vendor_id=? AND event=? AND schedule=?`);
    for (const row of rows) {
      if (!row.token||row.scheduled_start!==row.schedule||['ended','cancelled'].includes(row.status)||
          !row.email||isPlaceholderVendorEmail(row.email)) {
        db.prepare(`UPDATE billing_vendor_delivery SET sent_at=? WHERE auction_id=? AND vendor_id=? AND event=? AND schedule=?`)
          .run(now,row.auction_id,row.vendor_id,row.event,row.schedule);
        continue;
      }
      if (row.event==='invitation'&&!mayUseOperationalInvitations(db,row.auction_id)) continue;
      update.run(claim,now+300_000,row.auction_id,row.vendor_id,row.event,row.schedule);
      return row;
    }
  }).immediate();
  if (!job) return;
  const base=process.env.APP_BASE_URL||`http://localhost:${process.env.PORT||3000}`;
  const pending=job.event==='postponed'?sendEmail({to:job.email,
    subject:'NexTrade auction postponed',html:'<p>The scheduled auction was postponed. NexTrade will send updated arrangements when a new start is confirmed.</p>'}):
    sendAuctionInvitationEmail(job.email,job.company_name,job.auction_id,job.title,job.schedule,
      buildAccessUrl(base,job.auction_id,job.token!));
  const sent=await pending.then(result=>result.success,()=>false);
  if (!db.open) return;
  db.prepare(`UPDATE billing_vendor_delivery SET sent_at=?,claim=NULL,next_attempt=?
    WHERE auction_id=? AND vendor_id=? AND event=? AND schedule=? AND claim=?`)
    .run(sent?Date.now():null,Date.now()+Math.min(3_600_000,30_000*2**Math.min(job.attempt,7)),
      job.auction_id,job.vendor_id,job.event,job.schedule,claim);
}

