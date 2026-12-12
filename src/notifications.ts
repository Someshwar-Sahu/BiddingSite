import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import Database from 'better-sqlite3';
import { Server as SocketIOServer } from 'socket.io';
import { parseCookies, validateSession } from './auth.js';
import { hasCompanyFee } from './billing/company-fee-access.js';

export interface NotificationPayload {
  recipient_role: 'admin' | 'customer' | 'all';
  recipient_org_id?: string | null;
  recipient_user_ids?: readonly string[];
  emailRecipients?: boolean;
  dedupeKey?: string;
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
    | 'auction_concluded'
    | 'billing_contact_changed'
    | 'billing_policy_changed';
  reference_id?: string | null;
  target_url?: string | null;
}

export function customerNotificationRoom(companyId:string,userId:string) {
  return 'notification:customer:'+JSON.stringify([companyId,userId]);
}

export function persistNotification(db:Database.Database,payload:NotificationPayload) {
  if (!db.inTransaction) throw new Error('Notification recipients and delivery jobs require a write transaction.');
  const targeted = payload.recipient_user_ids !== undefined;
  const company = payload.recipient_org_id || null;
  if (targeted && (payload.recipient_role!=='customer' || !company)) throw new Error('Private recipient lists require a customer company.');
  const id = 'notif_'+randomUUID();
  const now = new Date().toISOString();
  const record = {id,recipient_role:payload.recipient_role,recipient_org_id:company,title:payload.title,message:payload.message,
    type:payload.type,reference_id:payload.reference_id??null,target_url:payload.target_url??null,is_read:0,created_at:now};
  const billingType=record.type==='billing_contact_changed' || record.type==='billing_policy_changed' ? record.type : null;
  const inserted = db.prepare(`INSERT INTO notifications (id,recipient_role,recipient_org_id,title,message,type,
      reference_id,target_url,is_read,created_at,targeted,dedupe_key,billing_type)
    VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?) ON CONFLICT(dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`)
    .run(id,record.recipient_role,company,record.title,record.message,billingType?'amendment_decision':record.type,record.reference_id,record.target_url,
      now,Number(targeted),payload.dedupeKey??null,billingType);
  if (!inserted.changes) return null;

  const recipients:string[] = [];
  if (company && payload.recipient_role==='customer' && (targeted || payload.emailRecipients)) {
    const selected = new Set(payload.recipient_user_ids);
    for (const userId of db.prepare(`SELECT id FROM platform_users WHERE organization_id=? AND role='customer'
      AND status='active' AND password_hash<>''`).pluck().all(company) as string[]) {
      if (targeted && !selected.has(userId)) continue;
      recipients.push(userId);
      if (targeted) db.prepare('INSERT INTO notification_recipients VALUES (?,?,?)').run(id,company,userId);
      if (payload.emailRecipients) db.prepare('INSERT INTO notification_email_outbox (notification_id,organization_id,user_id) VALUES (?,?,?)')
        .run(id,company,userId);
    }
  }
  return {record,targeted,recipients};
}

export function publishNotification(io:SocketIOServer|null,pending:ReturnType<typeof persistNotification>) {
  if (!io || !pending) return;
  const {record,targeted,recipients} = pending;
  for (const peer of io.sockets.sockets.values()) peer.data.revalidateRealtimeAccess?.();
  if (targeted && record.recipient_org_id) {
    for (const userId of recipients) {
      const room = customerNotificationRoom(record.recipient_org_id,userId);
      for (const peerId of io.sockets.adapter.rooms.get(room) ?? []) {
        const peer = io.sockets.sockets.get(peerId);
        if (peer && (record.type==='billing_policy_changed' || record.type==='billing_contact_changed' || peer.data.notificationAuth?.procurement)) {
          peer.emit('new_notification',record);
        }
      }
    }
    return;
  }
  if (record.recipient_role==='admin' || record.recipient_role==='all') io.to('role:admin').emit('new_notification',record);
  if (record.recipient_role==='customer' || record.recipient_role==='all') {
    io.to(record.recipient_org_id?'org:'+record.recipient_org_id:'role:customer').emit('new_notification',record);
  }
}

export function createNotification(db:Database.Database,io:SocketIOServer|null,payload:NotificationPayload) {
  try {
    const pending=db.transaction(()=>persistNotification(db,payload)).immediate();
    publishNotification(io,pending);
    return pending?.record??null;
  } catch (error) {
    console.warn('Failed to persist notification:',error);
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

  function scope(caller:Exclude<NotifCaller,null>) {
    if (caller.realm==='admin') return {filter:"n.targeted=0 AND n.recipient_role IN ('admin','all')",args:[]};
    const commercial = hasCompanyFee(db,caller.organizationId) ? '' : ' AND n.billing_type IS NOT NULL';
    return {filter:`n.recipient_role IN ('customer','all') AND (n.recipient_org_id=? OR n.recipient_org_id IS NULL)
      AND (n.targeted=0 OR EXISTS (SELECT 1 FROM notification_recipients r WHERE r.notification_id=n.id
        AND r.organization_id=? AND r.user_id=?))${commercial}`,args:[caller.organizationId,caller.organizationId,caller.userId]};
  }

  function canAccessNotification(caller:Exclude<NotifCaller,null>, id:unknown) {
    const {filter,args}=scope(caller);
    return Boolean(db.prepare(`SELECT 1 FROM notifications n WHERE n.id=? AND ${filter}`).get(id,...args));
  }
  // 1. Get notifications strictly scoped to the authenticated realm
  router.get('/notifications', (req, res) => {
    try {
      const caller = authenticateCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required for notifications realm.' });
      }

      const {filter,args}=scope(caller);
      const visible=`FROM notifications n LEFT JOIN notification_user_states s ON s.notification_id=n.id AND s.user_id=?
        WHERE ${filter} AND COALESCE(s.is_dismissed,0)=0`;
      const params=[caller.userId,...args];
      const notifications=db.prepare(`SELECT n.id,n.recipient_role,n.recipient_org_id,n.title,n.message,COALESCE(n.billing_type,n.type) AS type,
        n.reference_id,n.target_url,n.created_at,COALESCE(s.is_read,0) AS is_read ${visible}
        ORDER BY n.created_at DESC,n.rowid DESC LIMIT 40`).all(...params);
      const unreadCount=db.prepare(`SELECT COUNT(*) ${visible} AND COALESCE(s.is_read,0)=0`).pluck().get(...params);
      return res.json({notifications,unreadCount});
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

      if (!canAccessNotification(caller, req.params.id)) {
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

      const {filter,args}=scope(caller);
      db.prepare(`INSERT INTO notification_user_states (notification_id,user_id,is_read)
        SELECT n.id,?,1 FROM notifications n WHERE ${filter}
        ON CONFLICT(notification_id,user_id) DO UPDATE SET is_read=1`).run(caller.userId,...args);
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

      if (!canAccessNotification(caller, req.params.id)) {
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

