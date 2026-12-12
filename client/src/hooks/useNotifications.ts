import { useState, useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { NotificationItem } from '../types/procurement';

export const customerAuctionsUpdated = 'nextrade:customer-auctions-updated';
export const customerSessionInvalidated = 'nextrade:customer-session-invalidated';
export const feeActivityChanged = 'nextrade:fee-activity-changed';

export function useNotifications(realm: 'admin' | 'customer') {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount,setUnreadCount] = useState(0);
  const request=useRef<AbortController|null>(null);
  const clear=useCallback(()=>{
    request.current?.abort();
    setNotifications([]);setUnreadCount(0);
    if (realm === 'customer') window.dispatchEvent(new Event(customerSessionInvalidated));
  },[realm]);

  const refresh=useCallback(async ()=>{
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    try {
      const response=await fetch(`/api/notifications?realm=${realm}`,{signal:controller.signal});
      if (controller.signal.aborted) return;
      if (response.status===401) {clear();return;}
      if (!response.ok) return;
      const data=await response.json() as {notifications:NotificationItem[];unreadCount:number};
      if (!controller.signal.aborted) {setNotifications(data.notifications);setUnreadCount(data.unreadCount);}
    } catch { /* reconnect and subsequent safe refreshes can recover the feed */ }
  },[realm,clear]);

  useEffect(() => {
    void refresh();

    // 2. Connect WebSocket with declared realm auth
    const socket: Socket = io({ auth: { realm }, query: { realm } });
    const refreshAuctions = () => window.dispatchEvent(new Event(customerAuctionsUpdated));
    socket.on('connect', () => {
      socket.emit('authenticate_notifications', { realm });
      void refresh();
      if (realm === 'customer') refreshAuctions();
      window.dispatchEvent(new CustomEvent(feeActivityChanged,{detail:{realm}}));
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
      if (notif.type==='billing_policy_changed' || notif.type==='billing_contact_changed')
        window.dispatchEvent(new CustomEvent(feeActivityChanged,{detail:{realm,company:notif.reference_id}}));

      void refresh();
    });

    return () => {
      request.current?.abort();
      socket.disconnect();
    };
  }, [realm,clear,refresh]);

  const markRead = async (id?: string) => {
    const path = id === undefined ? 'mark-all-read' : `${encodeURIComponent(id)}/read`;
    const response = await fetch(`/api/notifications/${path}?realm=${realm}`, { method: 'POST' }).catch(() => null);
    if (!response?.ok) return false;
    await refresh();
    return true;
  };

  return { notifications, unreadCount, markRead };
}
