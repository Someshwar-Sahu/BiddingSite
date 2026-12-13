import { tenderTimeLabel } from '../types/tender-schedule';
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNotifications } from '../hooks/useNotifications';
import { NotificationItem } from '../types/procurement';

interface Props {
  realm: 'admin' | 'customer';
  onNavigate?: (url: string) => void;
}

export const NotificationBell: React.FC<Props> = ({ realm, onNavigate }) => {
  const { notifications, unreadCount, markRead } = useNotifications(realm);
  const [isOpen, setIsOpen] = useState(false);
  const [readError, setReadError] = useState('');
  const [savingRead, setSavingRead] = useState(false);
  const [position,setPosition] = useState<React.CSSProperties>();
  const trigger=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const panelId=useId();
  const title=realm==='admin'?'Desk Operations Feed':'Official Notifications';

  useLayoutEffect(()=>{
    if (!isOpen) return;
    const viewport=window.visualViewport;
    const margin=8;
    const place=()=>{
      const rect=trigger.current?.getBoundingClientRect();
      if (!rect) return;
      const x=viewport?.offsetLeft??0;
      const y=viewport?.offsetTop??0;
      const right=x+(viewport?.width??document.documentElement.clientWidth);
      const bottom=y+(viewport?.height??window.innerHeight);
      const width=Math.min(384,right-x-2*margin);
      const below=bottom-rect.bottom-2*margin;
      const above=rect.top-y-2*margin;
      const upwards=below<240&&above>below;
      setPosition({width,left:Math.max(x+margin,Math.min(rect.right-width,right-width-margin)),
        maxHeight:Math.max(0,Math.min(440,upwards?above:below)),
        ...(upwards?{bottom:window.innerHeight-rect.top+margin}:{top:rect.bottom+margin})});
    };
    const outside=(event:PointerEvent)=>{
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) setIsOpen(false);
    };
    const escape=(event:KeyboardEvent)=>{
      if (event.key!=='Escape'||event.defaultPrevented) return;
      event.preventDefault();
      setIsOpen(false);
      trigger.current?.focus();
    };
    place();
    panel.current?.focus({preventScroll:true});
    const observer=new ResizeObserver(place);
    if (trigger.current) observer.observe(trigger.current);
    window.addEventListener('resize',place);
    window.addEventListener('scroll',place,true);
    viewport?.addEventListener('resize',place);
    viewport?.addEventListener('scroll',place);
    document.addEventListener('pointerdown',outside);
    document.addEventListener('keydown',escape);
    return ()=>{
      observer.disconnect();
      window.removeEventListener('resize',place);
      window.removeEventListener('scroll',place,true);
      viewport?.removeEventListener('resize',place);
      viewport?.removeEventListener('scroll',place);
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('keydown',escape);
    };
  },[isOpen]);

  const saveRead = async (id?: string) => {
    setReadError('');
    setSavingRead(true);
    try {
      const saved = await markRead(id);
      if (!saved) setReadError('Unable to mark notifications as read. Please try again.');
      return saved;
    } finally {
      setSavingRead(false);
    }
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif.is_read && !(await saveRead(notif.id))) return;
    setIsOpen(false);
    const historicalBillingUpdate=realm==='customer'&&notif.type==='billing_policy_changed'&&notif.title==='Company billing settings updated';
    const target=realm==='admin' && notif.type==='amendment_request' && notif.target_url==='/admin/auctions'
      ? '/admin/auctions?tab=requests' : notif.target_url||(historicalBillingUpdate?'/customer/billing/pay-later':null);
    if (target?.startsWith(`/${realm}/`)) {
      if (onNavigate) {
        onNavigate(target);
      } else {
        window.location.href = target;
      }
    }
  };

  return (
    <div className="relative inline-block text-left">
      <button
        ref={trigger}
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 text-slate-300 hover:text-white rounded-lg hover:bg-slate-800 transition-colors focus:outline-none flex items-center justify-center cursor-pointer"
        title="Notifications"
        aria-label="Notifications"
        aria-expanded={isOpen}
        aria-controls={isOpen?panelId:undefined}
      >
        <span className="text-base select-none">🔔</span>
        {unreadCount > 0 && (
          <span aria-label={`${unreadCount} unread notifications`} className="absolute -top-0.5 -right-0.5 bg-red-600 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full ring-2 ring-slate-900 leading-tight animate-pulse">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && createPortal(
        <div ref={panel} id={panelId} role="region" aria-label={title} tabIndex={-1} style={position}
          className="fixed z-50 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-xs text-slate-800 shadow-2xl outline-none">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-[#1e2238] p-3 text-white">
            <div className="flex items-center gap-2 font-bold text-xs">
              <span aria-hidden="true">🔔</span> {title}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={savingRead}
                onClick={() => void saveRead()}
                className="text-[11px] text-blue-300 hover:text-white font-semibold hover:underline cursor-pointer"
              >
                Mark all read
              </button>
            )}
          </div>

          {readError && <p role="alert" className="px-3 py-2 text-red-700">{readError}</p>}
          <div role="group" className="min-h-0 max-h-80 overflow-y-auto overscroll-contain divide-y divide-slate-100" aria-label="Notification history" tabIndex={0}>
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-slate-400">
                <span className="text-xl block mb-1">📭</span>
                No notifications right now.
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  disabled={savingRead}
                  onClick={() => handleNotificationClick(n)}
                  className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors cursor-pointer flex items-start gap-3 ${
                    n.is_read ? 'opacity-70 bg-white' : 'bg-blue-50/60'
                  }`}
                >
                  <span className="text-lg flex-shrink-0 mt-0.5">⚡</span>
                  <div className="min-w-0 flex-1 space-y-0.5 break-words">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                      <strong className="font-bold text-slate-900 leading-snug">{n.title}</strong>
                      <span className="text-[10px] text-slate-400 whitespace-nowrap">
                        {tenderTimeLabel(n.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{n.message}</p>
                  </div>
                  {!n.is_read && <span aria-label="Unread" className="w-2 h-2 rounded-full bg-blue-600 mt-1.5 flex-shrink-0"></span>}
                </button>
              ))
            )}
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-3 py-2 text-[10px] text-slate-500">
            <span>NexTrade Real-Time Ledger</span>
            <span className="text-emerald-600 font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span> Connected
            </span>
          </div>
        </div>,document.body
      )}
    </div>
  );
};

