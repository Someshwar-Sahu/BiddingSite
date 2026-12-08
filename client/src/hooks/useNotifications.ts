import { useState, useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { NotificationItem } from '../types/procurement';

export const customerAuctionsUpdated = 'nextrade:customer-auctions-updated';
export const customerSessionInvalidated = 'nextrade:customer-session-invalidated';

export function useNotifications(realm: 'admin' | 'customer') {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const unreadCount = notifications.filter(notification => !notification.is_read).length;

  useEffect(() => {
    const requests = new AbortController();
    const clear = () => {
      requests.abort();
      setNotifications([]);
      if (realm === 'customer') window.dispatchEvent(new Event(customerSessionInvalidated));
    };
    // 1. Fetch persistent history
    fetch(`/api/notifications?realm=${realm}`, { signal: requests.signal })
      .then((res) => {
        if (res.status === 401) clear();
        return res.ok ? res.json() : null;
      })
      .then((data) => {
        if (data && !requests.signal.aborted) {
          setNotifications(data.notifications || []);
        }
      })
      .catch(() => {});

    // 2. Connect WebSocket with declared realm auth
    const socket: Socket = io({ auth: { realm }, query: { realm } });
    const refreshAuctions = () => window.dispatchEvent(new Event(customerAuctionsUpdated));
    socket.on('connect', () => {
      socket.emit('authenticate_notifications', { realm });
      if (realm === 'customer') refreshAuctions();
    });
    if (realm === 'customer') socket.on('auctions_updated', refreshAuctions);
    if (realm === 'customer') {
      socket.on('customer_session_invalidated', clear);
      socket.on('disconnect', (reason) => {
        if (reason === 'io server disconnect') clear();
      });
    }

    socket.on('new_notification', (notif: NotificationItem) => {
      // Client-side guard
      if (realm === 'admin' && notif.recipient_role !== 'admin' && notif.recipient_role !== 'all') return;
      if (realm === 'customer' && notif.recipient_role !== 'customer' && notif.recipient_role !== 'all') return;

      setNotifications(prev => prev.some(item => item.id === notif.id) ? prev : [notif, ...prev]);
    });

    return () => {
      requests.abort();
      socket.disconnect();
    };
  }, [realm]);

  const markRead = async (id?: string) => {
    const path = id === undefined ? 'mark-all-read' : `${encodeURIComponent(id)}/read`;
    const pending = new Set(notifications.filter(item => !item.is_read && (id === undefined || item.id === id)).map(item => item.id));
    const response = await fetch(`/api/notifications/${path}?realm=${realm}`, { method: 'POST' }).catch(() => null);
    if (!response?.ok) return false;
    setNotifications(prev => prev.map(item => pending.has(item.id) ? { ...item, is_read: 1 } : item));
    return true;
  };

  return { notifications, unreadCount, markRead };
}
