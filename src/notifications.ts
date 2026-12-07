import { Router } from 'express';
import Database from 'better-sqlite3';
import { Server as SocketIOServer } from 'socket.io';
import { parseCookies, validateSession } from './auth.js';

export interface NotificationPayload {
  recipient_role: 'admin' | 'customer' | 'all';
  recipient_org_id?: string | null;
  title: string;
  message: string;
  type:
    | 'tender_request_new'
    | 'tender_request_revised'
    | 'tender_request_approved'
    | 'tender_request_rejected'
    | 'amendment_request'
    | 'amendment_decision'
    | 'auction_live'
    | 'auction_concluded';
  reference_id?: string | null;
  target_url?: string | null;
}

export function createNotification(
  db: Database.Database,
  io: SocketIOServer | null,
  payload: NotificationPayload
) {
  const id = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO notifications (
        id, recipient_role, recipient_org_id, title, message, type, 
        reference_id, target_url, is_read, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      payload.recipient_role,
      payload.recipient_org_id || null,
      payload.title,
      payload.message,
      payload.type,
      payload.reference_id || null,
      payload.target_url || null,
      now
    );

    const record = {
      id,
      ...payload,
      is_read: 0,
      created_at: now,
    };

    // A cached Socket.IO room is not permanent authorization: re-check every
    // recipient's current login before sending any private notification.
    if (io) {
      for (const peer of io.sockets.sockets.values()) {
        if (typeof peer.data.revalidateRealtimeAccess === 'function') peer.data.revalidateRealtimeAccess();
      }
      if (payload.recipient_role === 'admin' || payload.recipient_role === 'all') {
        io.to('role:admin').emit('new_notification', record);
      }
      if (payload.recipient_role === 'customer' || payload.recipient_role === 'all') {
        if (payload.recipient_org_id) {
          io.to(`org:${payload.recipient_org_id}`).emit('new_notification', record);
        } else {
          io.to('role:customer').emit('new_notification', record);
        }
      }
    }

    return record;
  } catch (err) {
    console.warn('Failed to persist notification:', err);
    return null;
  }
}

export function createNotificationsRouter(db: Database.Database, io?: SocketIOServer): Router {
  const router = Router();

  type NotifCaller =
    | { realm: 'admin'; userId: string }
    | { realm: 'customer'; organizationId: string; userId: string }
    | null;

  function resolveRealm(req: any): 'admin' | 'customer' | 'vendor' | null {
    const requested = (req.query.realm as string) || (req.body?.realm as string) || (req.headers['x-nta-realm'] as string);
    if (requested === 'admin' || requested === 'customer' || requested === 'vendor') {
      return requested;
    }
    const referer = req.headers.referer || '';
    if (referer.includes('/admin')) return 'admin';
    if (referer.includes('/customer')) return 'customer';
    return null;
  }

  function authenticateCaller(req: any): NotifCaller {
    const cookies = parseCookies(req.headers.cookie);
    const realm = resolveRealm(req);

    if (realm === 'admin') {
      const adminSession = validateSession(db, cookies['nta_admin_session'], 'admin');
      return adminSession ? { realm: 'admin', userId: adminSession.userId } : null;
    }

    if (realm === 'customer') {
      const custSession = validateSession(db, cookies['nta_customer_session'], 'customer');
      return custSession && custSession.organizationId
        ? { realm: 'customer', organizationId: custSession.organizationId, userId: custSession.userId }
        : null;
    }

    if (realm === 'vendor') {
      return null;
    }

    // No explicit realm header/query/referer: authenticate strictly via session cookie
    const adminSession = validateSession(db, cookies['nta_admin_session'], 'admin');
    if (adminSession) return { realm: 'admin', userId: adminSession.userId };

    const custSession = validateSession(db, cookies['nta_customer_session'], 'customer');
    if (custSession && custSession.organizationId) {
      return { realm: 'customer', organizationId: custSession.organizationId, userId: custSession.userId };
    }

    return null;
  }

  function canAccessNotification(caller: Exclude<NotifCaller, null>, notif: any): boolean {
    if (caller.realm === 'admin') {
      return notif.recipient_role === 'admin' || notif.recipient_role === 'all';
    }
    const roleMatches = notif.recipient_role === 'customer' || notif.recipient_role === 'all';
    const orgMatches = !notif.recipient_org_id || notif.recipient_org_id === caller.organizationId;
    return roleMatches && orgMatches;
  }

  // 1. Get notifications strictly scoped to the authenticated realm
  router.get('/notifications', (req, res) => {
    try {
      const caller = authenticateCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required for notifications realm.' });
      }

      const filter = caller.realm === 'admin'
        ? "n.recipient_role IN ('admin', 'all')"
        : "n.recipient_role IN ('customer', 'all') AND (n.recipient_org_id = ? OR n.recipient_org_id IS NULL)";
      const params = caller.realm === 'admin' ? [caller.userId] : [caller.userId, caller.organizationId];
      const notifications = db.prepare(`
        SELECT n.*, COALESCE(s.is_read, 0) AS is_read
        FROM notifications n
        LEFT JOIN notification_user_states s ON s.notification_id = n.id AND s.user_id = ?
        WHERE ${filter} AND COALESCE(s.is_dismissed, 0) = 0
        ORDER BY n.created_at DESC LIMIT 40
      `).all(...params) as any[];
      return res.json({ notifications, unreadCount: notifications.filter(n => !n.is_read).length });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Mark single notification as read with strict realm & ownership validation
  router.post('/notifications/:id/read', (req, res) => {
    try {
      const caller = authenticateCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required to update notifications.' });
      }

      const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id) as any;
      if (!notif) return res.status(404).json({ error: 'Notification not found' });

      if (!canAccessNotification(caller, notif)) {
        return res.status(403).json({ error: 'Unauthorized to modify this notification.' });
      }

      db.prepare(`INSERT INTO notification_user_states (notification_id, user_id, is_read)
        VALUES (?, ?, 1) ON CONFLICT(notification_id, user_id) DO UPDATE SET is_read = 1`)
        .run(req.params.id, caller.userId);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Mark all notifications as read strictly for current realm
  router.post('/notifications/mark-all-read', (req, res) => {
    try {
      const caller = authenticateCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required for notifications realm' });
      }

      const filter = caller.realm === 'admin'
        ? "recipient_role IN ('admin', 'all')"
        : "recipient_role IN ('customer', 'all') AND (recipient_org_id = ? OR recipient_org_id IS NULL)";
      const params = caller.realm === 'admin' ? [caller.userId] : [caller.userId, caller.organizationId];
      db.prepare(`INSERT INTO notification_user_states (notification_id, user_id, is_read)
        SELECT id, ?, 1 FROM notifications WHERE ${filter}
        ON CONFLICT(notification_id, user_id) DO UPDATE SET is_read = 1`).run(...params);
      return res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Delete / dismiss a notification with strict realm & ownership validation
  router.delete('/notifications/:id', (req, res) => {
    try {
      const caller = authenticateCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required to delete notifications.' });
      }

      const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id) as any;
      if (!notif) return res.status(404).json({ error: 'Notification not found' });

      if (!canAccessNotification(caller, notif)) {
        return res.status(403).json({ error: 'Unauthorized to delete this notification.' });
      }

      if (caller.realm === 'customer' && !notif.recipient_org_id) {
        return res.status(403).json({ error: 'Unauthorized to delete system-wide broadcast notifications.' });
      }

      db.prepare(`INSERT INTO notification_user_states (notification_id, user_id, is_dismissed)
        VALUES (?, ?, 1) ON CONFLICT(notification_id, user_id) DO UPDATE SET is_dismissed = 1`)
        .run(req.params.id, caller.userId);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

