import {privateLots,standings,enterVisit,leaveVisit} from '../participation.js';
import { customerNotificationRoom } from '../notifications.js';
import { Server as SocketIOServer, Socket } from 'socket.io';
import Database from 'better-sqlite3';
import { AuctionRepository, parseUtcTimestamp } from '../auction-repository.js';
import { verifyInviteToken, type InviteRecord } from '../magic-link.js';
import { parseCookies, validateSession } from '../auth.js';
import { registrationCookie } from '../customer-registration-auth.js';
import {roomClock} from './clock-ticker.js';

interface ActiveSeat {
  socketId: string;
  auctionId:string;
  vendorId: string;
  claimedAt: Date;
  ownerSessionId: string;
  disconnectTimeout?: NodeJS.Timeout;
}

// In-memory state tracking:
// 1. Primary Bidding Seat: (auctionId:vendorId) -> ActiveSeat
const activeBiddingSeats = new Map<string, ActiveSeat>();

export function releaseDisconnectedVendorSeats(io:SocketIOServer|undefined,sessionId:string) {
  for(const [key,seat] of activeBiddingSeats){
    if(seat.ownerSessionId!==sessionId || !seat.disconnectTimeout) continue;
    clearTimeout(seat.disconnectTimeout);
    activeBiddingSeats.delete(key);
    io?.to('auction:'+seat.auctionId+':vendor:'+seat.vendorId).emit('bidding_seat_available',{auctionId:seat.auctionId,vendorId:seat.vendorId});
  }
}

// 2. Presence tracking: auctionId -> (vendorId -> Set<socketId>)
const auctionVendorPresence = new Map<string, Map<string, Set<string>>>();

export function isVendorPresentInAuction(auctionId: string, vendorId: string): boolean {
  const vendorMap = auctionVendorPresence.get(auctionId);
  if (!vendorMap) return false;
  const sockets = vendorMap.get(vendorId);
  return Boolean(sockets && sockets.size > 0);
}

export function registerAuctionSockets(
  io: SocketIOServer,
  db: Database.Database,
  repo: AuctionRepository
): void {
  // Also handle session revocation from team removal and supplier blacklist,
  // where no explicit browser logout request is sent.
  const recheckInterval = setInterval(() => {
    for (const peer of io.sockets.sockets.values()) {
      if (typeof peer.data.revalidateRealtimeAccess === 'function') peer.data.revalidateRealtimeAccess();
    }
  }, 3000);
  recheckInterval.unref?.();
  io.engine.on('close', () => clearInterval(recheckInterval));

  io.on('connection', (socket: Socket) => {
    // Strictly isolate notification subscriptions based on the declared realm of the socket
    const leaveNotificationRooms = () => {
      socket.leave('role:admin');
      socket.leave('role:customer');
      const prevRooms: string[] = Array.isArray(socket.data?.notifRooms) ? socket.data.notifRooms : [];
      for (const room of prevRooms) {
        socket.leave(room);
      }
      if (!socket.data) socket.data = {};
      socket.data.notifRooms = [];
      socket.data.notificationAuth = undefined;
    };

    const joinNotificationRoom = (room: string) => {
      socket.join(room);
      if (!socket.data) socket.data = {};
      if (!Array.isArray(socket.data.notifRooms)) socket.data.notifRooms = [];
      socket.data.notifRooms.push(room);
    };

    const applyNotificationAuth = (requestedRealm?: string) => {
      try {
        const cookies = parseCookies(socket.handshake.headers.cookie);
        const realm =
          requestedRealm ||
          (socket.handshake.auth?.realm as string) ||
          (socket.handshake.query?.realm as string);

        // Always remove socket from all previously joined notification rooms before re-authorizing
        leaveNotificationRooms();

        if (realm === 'admin') {
          const adminSession = validateSession(db, cookies['nta_admin_session'], 'admin');
          if (adminSession) {
            joinNotificationRoom('role:admin');
            socket.data.notificationAuth = {realm:'admin', sessionId:adminSession.sessionId};
          }
        } else if (realm === 'customer') {
          const custSession = validateSession(db, cookies['nta_customer_session'], 'customer');
          if (custSession && custSession.organizationId) {
            joinNotificationRoom(`org:${custSession.organizationId}`);
            joinNotificationRoom(customerNotificationRoom(custSession.organizationId,custSession.userId));
            joinNotificationRoom('role:customer');
            socket.data.notificationAuth = {realm:'customer', sessionId:custSession.sessionId, organizationId:custSession.organizationId};
          }
        } else if (realm === 'vendor') {
          const vendorSession = validateSession(db, cookies['nta_vendor_session'], 'vendor');
          if (vendorSession && vendorSession.organizationId) {
            joinNotificationRoom(`vendor:${vendorSession.organizationId}`);
            socket.data.notificationAuth = {realm:'vendor', sessionId:vendorSession.sessionId, vendorId:vendorSession.organizationId};
          }
        }
      } catch (e) {}
    };

    // Apply authorization upon connection based on handshake auth
    applyNotificationAuth();

    // Client explicitly declares and authenticates realm
    socket.on('authenticate_notifications', (data: { realm: string }) => {
      applyNotificationAuth(data?.realm);
    });

    socket.on('disconnect_notifications', () => {
      leaveNotificationRooms();
    });

    // A socket may move between auctions without disconnecting (e.g. SPA navigation).
    // Release the previous room and seat before entering another auction.
    const leaveAuctionParticipation = (retainDisconnectGrace: boolean, notifySeatAvailable = true) => {
      const session = socket.data;
      delete session.rankByLot;
      if (!session?.auctionId) return;
      const auctionId = session.auctionId as string;
      socket.leave(`auction:${auctionId}`);
      socket.leave(`auction:${auctionId}:observer`);
      socket.leave('auction:'+auctionId+':external');
      if (session.vendorId) {
        const vendorId = session.vendorId as string;
        socket.leave(`auction:${auctionId}:vendor:${vendorId}`);
        // Auction access can add a company-wide alert room independently of the
        // notification subscription. Drop it when the auction entitlement ends,
        // but preserve it when an authenticated vendor notification realm owns it.
        const companyRoom = `vendor:${vendorId}`;
        if (!Array.isArray(socket.data.notifRooms) || !socket.data.notifRooms.includes(companyRoom)) {
          socket.leave(companyRoom);
        }
        const vMap = auctionVendorPresence.get(auctionId);
        const presentSockets = vMap?.get(vendorId);
        presentSockets?.delete(socket.id);
        if(presentSockets?.size===0){
          vMap?.delete(vendorId);
          if(notifySeatAvailable) leaveVisit(db,auctionId,vendorId);
        }
        if (vMap?.size === 0) auctionVendorPresence.delete(auctionId);

        const seatKey = `${auctionId}:${vendorId}`;
        const seat = activeBiddingSeats.get(seatKey);
        if (seat?.socketId === socket.id) {
          if (seat.disconnectTimeout) clearTimeout(seat.disconnectTimeout);
          if (retainDisconnectGrace) {
            seat.disconnectTimeout = setTimeout(() => {
              // Never delete a newly claimed/reconnected seat.
              if (activeBiddingSeats.get(seatKey) === seat && seat.socketId === socket.id) {
                activeBiddingSeats.delete(seatKey);
                io.to(`auction:${auctionId}:vendor:${vendorId}`).emit('bidding_seat_available', {
                  vendorId,
                  auctionId,
                });
              }
            }, 60000);
            seat.disconnectTimeout.unref?.();
          } else {
            activeBiddingSeats.delete(seatKey);
            if (notifySeatAvailable) io.to(`auction:${auctionId}:vendor:${vendorId}`).emit('bidding_seat_available', {
              vendorId,
              auctionId,
            });
          }
        }
      }
      socket.data = { ...socket.data, auctionId: undefined, vendorId: undefined,
        role: undefined, isPrimaryBidder: false, roomAuth: undefined };
    };

    // Socket.IO rooms outlive HTTP requests. Revalidate membership against the
    // live session and exact invitation, not just the cookie present at handshake.
    // No new employee or per-lot seat is introduced here.
    const revalidateRealtimeAccess = () => {
      try {
        const notif = socket.data?.notificationAuth;
        const notificationSession=notif && validateSession(db, notif.sessionId, notif.realm);
        if (notif && !notificationSession) {
          leaveNotificationRooms();
          if (notif.realm === 'customer') socket.emit('customer_session_invalidated');
        }
        const room = socket.data?.roomAuth;
        if (!room || !socket.data?.auctionId) return;
        // Reuse only within this synchronous check. Never cache authorization across events.
        const roomSession=()=>notif && notif.sessionId===room.sessionId && notif.realm===room.realm
          ? notificationSession : validateSession(db,room.sessionId,room.realm);
        let allowed = false;
        if (room.realm === 'admin' || room.realm === 'customer') {
          const session = roomSession();
          allowed = !!session && (room.realm === 'admin' ||
            (session.organizationId === room.organizationId && !!db.prepare(
              'SELECT id FROM auctions WHERE id = ? AND customer_org_id = ?'
            ).get(socket.data.auctionId, room.organizationId)));
        } else if (room.realm === 'vendor') {
          const session = roomSession();
          const currentInvite = db.prepare(`SELECT i.is_revoked, i.expires_at, v.status, v.password_hash
            FROM auction_invites i JOIN vendors v ON v.id = i.vendor_id
            WHERE i.token = ? AND i.auction_id = ? AND i.vendor_id = ? AND i.role = 'vendor'`)
            .get(room.token, socket.data.auctionId, room.vendorId) as any;
          allowed = !!session && session.organizationId === room.vendorId &&
            !!currentInvite && !currentInvite.is_revoked && currentInvite.status === 'approved' &&
            !!currentInvite.password_hash && Date.now() < parseUtcTimestamp(currentInvite.expires_at).getTime();
        } else if (room.realm === 'observer_token') {
          const currentInvite = db.prepare(`SELECT role, is_revoked, expires_at FROM auction_invites
            WHERE token = ? AND auction_id = ?`).get(room.token, socket.data.auctionId) as any;
          allowed = !!currentInvite && currentInvite.role === 'customer_observer' &&
            !currentInvite.is_revoked && Date.now() < parseUtcTimestamp(currentInvite.expires_at).getTime();
        }
        if (!allowed) {
          leaveAuctionParticipation(false);
          socket.emit('error_message', {code:'AUTH_EXPIRED', message:'Your auction access has ended. Sign in or obtain a current invitation.'});
        }
      } catch {
        // Fail closed if the authorization store becomes unavailable.
        leaveNotificationRooms();
        if (socket.data?.auctionId) leaveAuctionParticipation(false);
      }
    };
    socket.data.revalidateRealtimeAccess = revalidateRealtimeAccess;

    // 1. Join room and authenticate with Magic Link token or active session cookie
    socket.on('join_room', (data: { auctionId: string; token?: string }) => {
      try {
        if (!data || typeof data.auctionId !== 'string' || !data.auctionId.trim() ||
            (data.token !== undefined && typeof data.token !== 'string')) {
          return socket.emit('error_message', { code: 'INVALID_ROOM', message: 'A valid auction room ID is required.' });
        }
        revalidateRealtimeAccess();
        if (socket.data?.auctionId && socket.data.auctionId !== data.auctionId) {
          leaveAuctionParticipation(false);
        }
        const cookies = parseCookies(socket.handshake.headers.cookie);
        // An authorized buyer session is authoritative even if an old observer URL
        // still carries a stale key. A vendor may recover only their OWN old link.
        const buyerSession = validateSession(db, cookies['nta_customer_session'], 'customer');
        const adminSessionForRoom = validateSession(db, cookies['nta_admin_session'], 'admin');
        const roomAuction = db.prepare('SELECT customer_org_id,status,auction_type,scheduled_start,current_end,reschedule_required FROM auctions WHERE id = ?').get(data.auctionId) as any;
        if (data.token && roomAuction &&
            (adminSessionForRoom || (buyerSession && buyerSession.organizationId === roomAuction.customer_org_id))) {
          data.token = undefined;
        }
        if (data.token) {
          const vendorSessionForRoom = validateSession(db, cookies['nta_vendor_session'], 'vendor');
          if (vendorSessionForRoom?.organizationId) {
            const supplied = db.prepare("SELECT vendor_id FROM auction_invites WHERE auction_id = ? AND token = ? AND role = 'vendor'")
              .get(data.auctionId, data.token) as any;
            if (supplied?.vendor_id === vendorSessionForRoom.organizationId) {
              const fresh = db.prepare(`SELECT token FROM auction_invites WHERE auction_id = ? AND vendor_id = ?
                AND role = 'vendor' AND is_revoked = 0 AND datetime(expires_at) > datetime('now')
                ORDER BY datetime(expires_at) DESC LIMIT 1`)
                .get(data.auctionId, vendorSessionForRoom.organizationId) as any;
              if (fresh) data.token = fresh.token;
            }
          }
        }

        // A. Direct session authentication for Corporate Buyer or Operations Lead
        if (!data.token) {
          const custSession = validateSession(db, cookies['nta_customer_session'], 'customer');
          const adminSession = validateSession(db, cookies['nta_admin_session'], 'admin');
          const vendorSession = validateSession(db, cookies['nta_vendor_session'], 'vendor');

          if (!adminSession && custSession && custSession.organizationId) {
            const auc = db.prepare('SELECT a.*, o.name as org_name FROM auctions a JOIN organizations o ON a.customer_org_id = o.id WHERE a.id = ?').get(data.auctionId) as any;
            if (auc && auc.customer_org_id === custSession.organizationId) {
              // Rejoining the same auction on one socket must not retain a
              // former vendor/observer room or a former primary bidding seat.
              if (socket.data?.auctionId === data.auctionId) leaveAuctionParticipation(false);
              socket.join(`auction:${data.auctionId}`);
              socket.join(`auction:${data.auctionId}:observer`);
              socket.data = { ...socket.data,
                role: 'customer_observer',
                auctionId: data.auctionId,
                companyName: `${auc.org_name} (Observer)`,
                roomAuth: {realm:'customer', sessionId:custSession.sessionId, organizationId:custSession.organizationId},
              };
              const lots = repo.getLotsForAuction(data.auctionId);
              return socket.emit('room_joined', { auction_type:roomAuction.auction_type,clock:roomClock(auc),
                role: 'customer_observer',
                companyName: `${auc.org_name} (Observer)`,
                lots,
                status: auc.status,
              });
            }
          } else if (adminSession) {
            const auc = db.prepare('SELECT * FROM auctions WHERE id = ?').get(data.auctionId) as any;
            if (!auc) return socket.emit('error_message', { code: 'INVALID_ROOM', message: 'Auction not found.' });
            if (socket.data?.auctionId === data.auctionId) leaveAuctionParticipation(false);
            socket.join(`auction:${data.auctionId}`);
            socket.join(`auction:${data.auctionId}:observer`);
            socket.data = { ...socket.data,
              role: 'customer_observer',
              auctionId: data.auctionId,
              companyName: 'NTA Operations (Spectator)',
              roomAuth: {realm:'admin', sessionId:adminSession.sessionId},
            };
            const lots = repo.getLotsForAuction(data.auctionId);
            return socket.emit('room_joined', { auction_type:roomAuction.auction_type,clock:roomClock(auc),
              role: 'customer_observer',
              companyName: 'NTA Operations (Spectator)',
              lots,
              status: auc?.status || 'live',
            });
          } else if (vendorSession && vendorSession.organizationId) {
            // Supplier authenticated via persistent session cookie without token in query
            const invite = db.prepare(`SELECT * FROM auction_invites WHERE auction_id = ? AND vendor_id = ? AND is_revoked = 0
               AND datetime(expires_at) > datetime('now') ORDER BY datetime(expires_at) DESC LIMIT 1`).get(data.auctionId, vendorSession.organizationId) as any;
            if (invite) {
              data.token = invite.token;
            }
          }

          if (!data.token) {
            return socket.emit('error_message', {
              code: 'INVALID_TOKEN',
              message: 'Authentication token or active buyer session required to view this auction room.',
            });
          }
        }

        // B. Token-based Supplier / Observer verification
        const invite = db
          .prepare(`
            SELECT i.*, v.company_name as vendorCompanyName, v.status as vendorStatus 
            FROM auction_invites i 
            LEFT JOIN vendors v ON i.vendor_id = v.id 
            WHERE i.token = ? AND i.auction_id = ?
          `)
          .get(data.token, data.auctionId) as any;

        if (!invite) {
          return socket.emit('error_message', {
            code: 'INVALID_TOKEN',
            message: 'Invalid or unrecognized access link for this auction.',
          });
        }

        const authorization = socket.handshake.headers.authorization;
        if (invite.role === 'customer_observer' && (cookies['nta_customer_session'] || cookies[registrationCookie] ||
            (authorization?.startsWith('Bearer ') && validateSession(db, authorization.slice(7), 'customer')))) {
          return socket.emit('error_message', {
            code: 'ACCESS_DENIED',
            message: 'This auction is outside your signed-in company. Open an authorized external link in a signed-out context.',
          });
        }

        const inviteRecord: InviteRecord = {
          token: invite.token,
          auctionId: invite.auction_id,
          role: invite.role,
          vendorId: invite.vendor_id || undefined,
          vendorCompanyName: invite.vendorCompanyName || undefined,
          vendorStatus: invite.vendorStatus || undefined,
          expiresAt: parseUtcTimestamp(invite.expires_at),
          isRevoked: Boolean(invite.is_revoked),
        };

        const auth = verifyInviteToken(inviteRecord);
        if (!auth.isAuthorized || auth.requiresOnboarding) {
          return socket.emit('error_message', {
            code: auth.requiresOnboarding ? 'ONBOARDING_REQUIRED' : auth.errorCode,
            message: auth.requiresOnboarding
              ? 'Please complete supplier KYC onboarding and set your access PIN before joining the live bidding room.'
              : auth.errorMessage,
          });
        }

        // Vendor authorization is based on BOTH auction invitation and a
        // previously verified company PIN session. Token-only users must login.
        const vendorSession = validateSession(db, cookies['nta_vendor_session'], 'vendor');
        if (auth.role === 'vendor') {
          const supplier = db.prepare('SELECT status, password_hash FROM vendors WHERE id = ?')
            .get(invite.vendor_id) as {status: string; password_hash: string | null} | undefined;
          if (!supplier || supplier.status !== 'approved' || !supplier.password_hash) {
            return socket.emit('error_message', {code: 'ONBOARDING_REQUIRED', message: 'Supplier approval and PIN activation are required.'});
          }
          if (!vendorSession || vendorSession.organizationId !== invite.vendor_id) {
            return socket.emit('error_message', {code: 'LOGIN_REQUIRED', message: 'Sign in using your supplier email and PIN to participate in bidding.'});
          }
        }

        let companyName = auth.companyName;
        if(invite.role==='customer_observer') companyName='External observer';

        // This socket may previously have joined this same auction under a
        // different role or invitation. A successful rejoin replaces *all*
        // prior auction entitlements instead of accumulating private rooms.
        if (socket.data?.auctionId === data.auctionId) {
          const isSameVendorRejoin = auth.role === 'vendor' && socket.data.role === 'vendor' &&
            socket.data.vendorId === invite.vendor_id;
          // An idempotent join must not falsely advertise a free seat to
          // waiting colleagues while the original holder immediately reclaims it.
          leaveAuctionParticipation(false, !isSameVendorRejoin);
        }

        // Historical invitations can display the terminal notice without acquiring a seat.
        if (auth.role==='vendor' && ['ended','cancelled'].includes(roomAuction?.status)) {
          return socket.emit('room_joined',{auction_type:roomAuction.auction_type,
            auctionId:data.auctionId,role:'vendor',vendorId:invite.vendor_id,companyName,
            status:roomAuction.status,lots:privateLots(db,data.auctionId,repo.getLotsForAuction(data.auctionId),invite.vendor_id),
            isPrimaryBidder:false,activeBidderSeatHeld:false
          });
        }
        // Join company-wide room for cross-auction alerts
        if (invite.vendor_id) {
          socket.join(`vendor:${invite.vendor_id}`);
        }

        // Presence & Single Active Bidding Seat Concurrency
        let isPrimaryBidder = false;
        const seatKey = `${data.auctionId}:${invite.vendor_id}`;

        if (auth.role === 'vendor' && invite.vendor_id) {
          // Track room presence
          if (!auctionVendorPresence.has(data.auctionId)) {
            auctionVendorPresence.set(data.auctionId, new Map());
          }
          const vMap = auctionVendorPresence.get(data.auctionId)!;
          if (!vMap.has(invite.vendor_id)) {
            vMap.set(invite.vendor_id, new Set());
          }
          vMap.get(invite.vendor_id)!.add(socket.id);
          enterVisit(db,data.auctionId,invite.vendor_id);

          // Evaluate Primary Bidder Seat
          const currentSeat = activeBiddingSeats.get(seatKey);
          if (!currentSeat) {
            // First member to join claims the seat
            activeBiddingSeats.set(seatKey, {
              socketId: socket.id,
              auctionId:data.auctionId,
              vendorId: invite.vendor_id,
              claimedAt: new Date(),
              ownerSessionId: vendorSession!.sessionId,
            });
            isPrimaryBidder = true;
          } else if (currentSeat.disconnectTimeout && currentSeat.ownerSessionId === vendorSession!.sessionId) {
            // Reconnect recovery is reserved for the SAME authenticated session.
            clearTimeout(currentSeat.disconnectTimeout);
            currentSeat.disconnectTimeout = undefined;
            currentSeat.socketId = socket.id;
            isPrimaryBidder = true;
          } else if (currentSeat.socketId === socket.id) {
            isPrimaryBidder = true;
          } else {
            // A colleague already holds the active bidding seat -> Join as Read-Only Mirror
            isPrimaryBidder = false;
          }
        }

        socket.data = { ...socket.data,
          auctionId: data.auctionId,
          role: auth.role,
          vendorId: invite.vendor_id,
          companyName: companyName || 'Participant',
          isPrimaryBidder,
          inviteToken: data.token,
          bidderSessionId: vendorSession?.sessionId,
          roomAuth: auth.role === 'vendor'
            ? {realm:'vendor', sessionId:vendorSession!.sessionId, vendorId:invite.vendor_id, token:data.token}
            : {realm:'observer_token', token:data.token},
        };

        const roomName = `auction:${data.auctionId}`;
        socket.join(roomName);
        if (auth.role === 'vendor' && invite.vendor_id) {
          socket.join(`auction:${data.auctionId}:vendor:${invite.vendor_id}`);
        } else if (auth.role === 'customer_observer') {
          socket.join(`auction:${data.auctionId}:external`);
        }

        const rawLots = repo.getLotsForAuction(data.auctionId);
        const lots=privateLots(db,data.auctionId,rawLots,auth.role==='vendor'?invite.vendor_id:undefined);
        if(auth.role==='vendor') socket.data.rankByLot=new Map(lots.map(lot=>[lot.id,lot.myRank]));

        socket.emit('room_joined', { auction_type:roomAuction.auction_type,clock:roomClock(roomAuction),
          auctionId: data.auctionId,
          role: auth.role,
          vendorId: invite.vendor_id,
          companyName: socket.data.companyName,
          status: roomAuction.status,
          lots,
          isPrimaryBidder,
          activeBidderSeatHeld: auth.role === 'vendor' ? !isPrimaryBidder : false,
        });
      } catch (err: any) {
        socket.emit('error_message', {
          code: 'SERVER_ERROR',
          message: err.message || 'An error occurred while joining the auction room.',
        });
      }
    });

    // Explicitly relinquish bidding controls to a waiting teammate
    socket.on('relinquish_bidding_seat', () => {
      const session = socket.data;
      if (!session || !session.auctionId || !session.vendorId) return;

      const seatKey = `${session.auctionId}:${session.vendorId}`;
      const seat = activeBiddingSeats.get(seatKey);

      if (seat && seat.socketId === socket.id) {
        activeBiddingSeats.delete(seatKey);
        session.isPrimaryBidder = false;
        socket.emit('seat_relinquished');
        io.to(`auction:${session.auctionId}:vendor:${session.vendorId}`).emit('bidding_seat_available', {
          vendorId: session.vendorId,
          auctionId: session.auctionId,
        });
      }
    });

    // Mirror colleague claims an available bidding seat
    socket.on('claim_bidding_seat', () => {
      const session = socket.data;
      if (!session || !session.auctionId || !session.vendorId || session.role !== 'vendor') return;
      if (!db.prepare("SELECT 1 FROM auctions WHERE id=? AND status IN ('live','scheduled','extended') AND julianday(current_end)>julianday('now')").get(session.auctionId))
        return socket.emit('error_message',{code:'AUCTION_CLOSED',message:'Bidding is closed.'});

      const seatKey = `${session.auctionId}:${session.vendorId}`;
      const seat = activeBiddingSeats.get(seatKey);

      const cookies = parseCookies(socket.handshake.headers.cookie);
      const vendorSession = validateSession(db, cookies['nta_vendor_session'], 'vendor');
      const inv = db.prepare(`SELECT i.expires_at, i.is_revoked, v.status, v.password_hash
        FROM auction_invites i JOIN vendors v ON v.id = i.vendor_id
        WHERE i.token = ? AND i.auction_id = ? AND i.vendor_id = ? AND i.role = 'vendor'`)
        .get(session.inviteToken, session.auctionId, session.vendorId) as any;
      if (!vendorSession || vendorSession.organizationId !== session.vendorId ||
          !inv || inv.is_revoked || new Date() > parseUtcTimestamp(inv.expires_at) ||
          inv.status !== 'approved' || !inv.password_hash) {
        return socket.emit('error_message', {code: 'UNAUTHORIZED', message: 'Reauthenticate with an active supplier invitation.'});
      }
      if (!seat) {
        activeBiddingSeats.set(seatKey, {
          socketId: socket.id,
          auctionId:session.auctionId,
          vendorId: session.vendorId,
          ownerSessionId: vendorSession.sessionId,
          claimedAt: new Date(),
        });
        session.isPrimaryBidder = true;
        socket.emit('seat_claimed_success');
        io.to(`auction:${session.auctionId}:vendor:${session.vendorId}`).emit('bidding_seat_occupied', {
          vendorId: session.vendorId,
          auctionId: session.auctionId,
        });
      } else {
        socket.emit('error_message', {
          code: 'SEAT_UNAVAILABLE',
          message: 'The bidding seat is currently held by a teammate.',
        });
      }
    });

    // 2. Submit a bid using only the direction stored on the auction.
    socket.on('submit_bid', (data: { lotId: string; amount: number }) => {
      const session = socket.data;

      if (!session || !session.auctionId) {
        return socket.emit('error_message', {
          code: 'UNAUTHORIZED',
          message: 'You must join the room first.',
        });
      }

      if (session.role === 'customer_observer') {
        return socket.emit('error_message', {
          code: 'OBSERVER_CANNOT_BID',
          message: 'Customer Observers are in read-only mode and cannot place bids.',
        });
      }

      if (!data || typeof data.lotId !== 'string' || !data.lotId.trim()) {
        return socket.emit('error_message', {
          code: 'INVALID_BID',
          message: 'A valid lot ID and bid amount are required.',
        });
      }

      let bidResult: ReturnType<AuctionRepository['placeBid']>;
      try {
        bidResult = db.transaction(() => {
          // Token revocation/expiry must take effect even on sockets that joined earlier.
          if (session.role !== 'vendor' || !session.vendorId) {
            throw Object.assign(new Error(), {
              code: 'UNAUTHORIZED',
              message: 'Only invited suppliers can place bids.',
            });
          }
          const exactInvite = db.prepare(`
            SELECT i.expires_at, i.is_revoked, v.status, v.password_hash
            FROM auction_invites i JOIN vendors v ON v.id = i.vendor_id
            WHERE i.token = ? AND i.auction_id = ? AND i.vendor_id = ? AND i.role = 'vendor' AND v.approval_revoked=0
          `).get(session.inviteToken, session.auctionId, session.vendorId) as any;
          if (!exactInvite || exactInvite.is_revoked || !(new Date() < parseUtcTimestamp(exactInvite.expires_at)) ||
              exactInvite.status !== 'approved' || !exactInvite.password_hash) {
            throw Object.assign(new Error(), {code: 'INVALID_TOKEN', message: 'Your invitation expired, was revoked or your supplier access is inactive.'});
          }
          const vendorCookies = parseCookies(socket.handshake.headers.cookie);
          const checkedSession = validateSession(db, vendorCookies['nta_vendor_session'], 'vendor');
          if (!checkedSession || checkedSession.organizationId !== session.vendorId ||
              checkedSession.sessionId !== session.bidderSessionId) {
            throw Object.assign(new Error(), {code: 'LOGIN_REQUIRED', message: 'Your supplier session expired. Sign in again.'});
          }

          // Concurrency check: only the current Primary Bidder socket can submit bids.
          const liveSeat = activeBiddingSeats.get(`${session.auctionId}:${session.vendorId}`);
          if (!session.isPrimaryBidder || liveSeat?.socketId !== socket.id) {
            throw Object.assign(new Error(), {
              code: 'NOT_PRIMARY_BIDDER',
              message: 'Your terminal is in Read-Only Mirror mode. A teammate is holding the active bidding seat for your company.',
            });
          }

          // Strict Enterprise Clock & Status Check
          const activeAuction = db
            .prepare('SELECT status, current_end FROM auctions WHERE id = ?')
            .get(session.auctionId) as { status: string; current_end: string } | undefined;

          if (!activeAuction || (activeAuction.status !== 'live' && activeAuction.status !== 'extended')) {
            throw Object.assign(new Error(), {
              code: 'AUCTION_NOT_LIVE',
              message: `Bidding is strictly closed. This tender is currently in "${activeAuction?.status || 'unknown'}" status.`,
            });
          }

          if (new Date() >= parseUtcTimestamp(activeAuction.current_end)) {
            throw Object.assign(new Error(), {
              code: 'AUCTION_EXPIRED',
              message: 'The official bidding window has expired. No further bids are accepted.',
            });
          }

          const lot=db.prepare('SELECT auction_id FROM lots WHERE id=?').pluck().get(data.lotId);
          if (lot!==session.auctionId) {
            throw Object.assign(new Error('Invalid lot for this auction room.'),{code:'LOT_NOT_IN_AUCTION'});
          }
          return repo.placeBid(data.lotId,session.vendorId,data.amount,session.auctionId);
        }).immediate();
      } catch (err:any) {
        const storageError=String(err.code||'').startsWith('SQLITE');
        return socket.emit('error_message',{
          code:storageError?'BID_STORAGE_ERROR':err.code||'INVALID_BID',
          message:storageError?'Bid could not be saved. Please retry.':err.message,
        });
      }

      const previousL1VendorId = bidResult.previousLeader;
      try {
        const roomName = `auction:${session.auctionId}`;

        // Do not broadcast buyer identities to revoked/logged-out sockets.
        const recipients=new Set(io.sockets.adapter.rooms.get(roomName));
        if(previousL1VendorId && bidResult.leading && previousL1VendorId!==session.vendorId){
          for(const id of io.sockets.adapter.rooms.get('vendor:'+previousL1VendorId)??[]) recipients.add(id);
        }
        for(const id of recipients) io.sockets.sockets.get(id)?.data.revalidateRealtimeAccess?.();

        const publicBid = {
          lotId: data.lotId,
          amount: bidResult.amount,
          auction_type:bidResult.auctionType, nextLimit:bidResult.nextLimit,
          ...(bidResult.auctionType==='forward'?{newMinAllowedBid:bidResult.nextLimit}:{newMaxAllowedBid:bidResult.nextLimit}),
          // Do not send a competitor's actual vendor ID to rival bidders.
          vendorId: '__another_vendor__',
          vendorCompanyName: null,
          timestamp: new Date().toISOString(),
        };
        const ownVendorRoom = `${roomName}:vendor:${session.vendorId}`;
        const observerRoom = `${roomName}:observer`;
        if(!bidResult.blind) io.to(roomName).except(ownVendorRoom).except(observerRoom).emit('bid_placed',publicBid);
        const identifiedBid = { ...publicBid, vendorId: session.vendorId,
          vendorCompanyName: session.companyName,leading:bidResult.leading };
        // Preserve L1 self-identification and sound/toast feedback for the winning supplier's team.
        if(!bidResult.blind) io.to(ownVendorRoom).emit('bid_placed', identifiedBid);
        for(const entry of standings(db,session.auctionId,data.lotId)){
          const accepted=entry.vendor_id===session.vendorId;
          const team=io.sockets.adapter.rooms.get(roomName+':vendor:'+entry.vendor_id);
          if(!team) continue;
          for(const id of team){
            const peer=io.sockets.sockets.get(id);
            if(!peer) continue;
            const ranks:Map<string,number|null>|undefined=peer.data.rankByLot;
            // The submitter always needs confirmation, even when already first.
            if(!accepted && ranks?.get(data.lotId)===entry.rank) continue;
            peer.emit('my_rank',{
              lotId:data.lotId,auction_type:bidResult.auctionType,rank:entry.rank,own:entry.amount,
              ...(accepted?{nextLimit:bidResult.nextLimit}:{}),accepted,blind:bidResult.blind
            });
            ranks?.set(data.lotId,entry.rank);
          }
        }
        // Preserve full buyer/admin audit detail, without exposing identity to competitors.
        io.to(observerRoom).emit('bid_placed', identifiedBid);

        // Outbid alert routing
        if (bidResult.leading && previousL1VendorId && previousL1VendorId !== session.vendorId) {
          // Standard in-room alert
          io.to(`${roomName}:vendor:${previousL1VendorId}`).emit('outbid_alert', {
            lotId: data.lotId,
            outbidVendorId: previousL1VendorId,
            auction_type:bidResult.auctionType,
            ...(!bidResult.blind && (bidResult.auctionType==='forward'?{newHighestBid:bidResult.amount}:{newLowestBid:bidResult.amount})),
          });

          // Smart Presence Routing: Check if previous L1 vendor has anyone in this room
          const isManned = isVendorPresentInAuction(session.auctionId, previousL1VendorId);
          if (!isManned) {
            // Tender is UNMANNED by that company! Emit cross-auction urgent alert to their company channel
            const lotRow = db.prepare('SELECT product_name FROM lots WHERE id = ?').get(data.lotId) as any;
            const auctionRow = db.prepare('SELECT title FROM auctions WHERE id = ?').get(session.auctionId) as any;

            io.to(`vendor:${previousL1VendorId}`).emit('cross_auction_unattended_alert', {
              type: 'outbid',
              auctionId: session.auctionId,
              auctionTitle: auctionRow?.title || session.auctionId,
              lotId: data.lotId,
              productName: lotRow?.product_name || `Lot #${data.lotId}`,
              auction_type:bidResult.auctionType,
            ...(!bidResult.blind && (bidResult.auctionType==='forward'?{newHighestBid:bidResult.amount}:{newLowestBid:bidResult.amount})),
              message: `⚠️ Unattended Tender Alert: You were OUTBID on ${lotRow?.product_name || 'your lot'} in "${auctionRow?.title || session.auctionId}"! No active bidder from your company is in that room.`,
            });
          }
        }

        const {extension}=bidResult;
        if (extension.extended) io.to(roomName).emit('auction_extended',{
          remainingMs:Math.max(0,extension.newEndTime.getTime()-Date.now()),
          newEndTime:extension.newEndTime.toISOString(),
          isHardStopReached:extension.isHardStopReached,
        });
      } catch (err: any) {
        console.error('Committed bid broadcast failed.');
        socket.emit('error_message',{code:'BID_COMMITTED',message:'Bid saved. Reconnect to refresh the room.'});
      }
    });

    // A network drop retains the same-company primary seat for 60 seconds.
    socket.on('disconnect', () => leaveAuctionParticipation(true));
  });
}
