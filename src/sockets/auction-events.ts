import type {Server as SocketIOServer} from 'socket.io';
import type Database from 'better-sqlite3';

/** Notify authorized viewers of a status change without leaking private
 * auction references to arbitrary (including anonymous) WebSocket clients.
 * Admin, buyer, invited-supplier dashboard and auction-room updates survive.
 */
export function emitScopedAuctionStatus(io:SocketIOServer, db:Database.Database,
  auctionId:string, customerOrgId:string, status:string):void {
  // Cookies and room membership can become invalid between periodic checks.
  for (const peer of io.sockets.sockets.values()) {
    if (typeof peer.data.revalidateRealtimeAccess==='function') peer.data.revalidateRealtimeAccess();
  }
  let targets=io.to(`auction:${auctionId}`).to('role:admin').to(`org:${customerOrgId}`);
  const suppliers=db.prepare(`SELECT DISTINCT i.vendor_id AS id FROM auction_invites i
    JOIN vendors v ON v.id=i.vendor_id
    WHERE i.auction_id=? AND i.role='vendor' AND i.is_revoked=0 AND v.status='approved'`)
    .all(auctionId) as Array<{id:string}>;
  for(const {id} of suppliers) targets=targets.to(`vendor:${id}`);
  targets.emit('auction_status_changed',{auctionId,status});
  targets.emit('auctions_updated');
}
