import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { generateMagicToken } from './magic-link.js';
import { parseUtcTimestamp } from './auction-repository.js';

export function auctionInviteExpiry(db: Database.Database, auctionId: string): string {
  const auction = db.prepare('SELECT current_end, scheduled_end FROM auctions WHERE id = ?')
    .get(auctionId) as { current_end: string; scheduled_end: string } | undefined;
  if (!auction) throw new Error('Auction not found for invitation.');
  const end = parseUtcTimestamp(auction.current_end || auction.scheduled_end).getTime();
  if (!Number.isFinite(end)) throw new Error('Auction has an invalid end time.');
  return new Date(Math.max(Date.now() + 7 * 86400_000, end + 86400_000)).toISOString();
}

export function refreshActiveInvitations(db: Database.Database, auctionId: string, rescheduling=false) {
  if(rescheduling) {
    const expired=db.prepare(`SELECT DISTINCT i.vendor_id FROM auction_invites i JOIN vendors v ON i.vendor_id=v.id
      WHERE i.auction_id=? AND i.role='vendor' AND i.is_revoked=0 AND julianday(i.expires_at)<=julianday('now')
        AND v.status='approved' AND v.approval_revoked=0`).pluck().all(auctionId) as string[];
    for(const vendor of expired) issueAuctionInvitation(db,auctionId,'vendor',vendor);
  }
  db.prepare(`UPDATE auction_invites SET expires_at=? WHERE auction_id=? AND is_revoked=0
    AND julianday(expires_at)>julianday('now')`).run(auctionInviteExpiry(db, auctionId), auctionId);
}

export function issueAuctionInvitation(db: Database.Database, auctionId: string, role: string, vendorId: string | null) {
  return db.transaction(() => {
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

