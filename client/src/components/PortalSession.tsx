import React, { useEffect, useState } from 'react';

type Realm = 'admin' | 'customer' | 'vendor';
const key = (realm: Realm) => 'nextrade:logout:' + realm;
const logoutEvent = (realm: Realm) => key(realm) + ':pending';

export function usePortalLogout(realm: Realm) {
  const [logoutPending, setPending] = useState(false);
  const [logoutError, setError] = useState('');
  const handleLogout = async () => {
    if (logoutPending) return;
    setPending(true);
    setError('');
    window.dispatchEvent(new CustomEvent(logoutEvent(realm), {detail: true}));
    try {
      const res = await fetch('/api/' + realm + '/logout', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      });
      if (!res.ok || (await res.json()).success !== true) throw Error();
      // No account details or session material in the cross-tab signal.
      try { localStorage.setItem(key(realm), String(Date.now())); } catch { /* focus checks remain active */ }
      window.location.replace('/' + realm + '/login');
    } catch {
      setPending(false);
      setError('Unable to sign out. Please try again.');
      window.dispatchEvent(new CustomEvent(logoutEvent(realm), {detail: false}));
    }
  };
  return {handleLogout, logoutPending, logoutError};
}

export function PortalSession({realm, children}: React.PropsWithChildren<{realm: Realm}>) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let identity: string | undefined;
    let current: AbortController | undefined;
    let leaving = false;
    let signingOut = false;
    const original = window.fetch;
    const leave = () => {
      if (leaving) return;
      leaving = true;
      current?.abort();
      setReady(false);
      window.location.replace('/' + realm + '/login');
    };
    const verify = async () => {
      if (leaving || signingOut) return;
      current?.abort();
      const check = current = new AbortController();
      try {
        const res = await original('/api/' + realm + '/me', {
          cache: 'no-store', signal: AbortSignal.any([check.signal, AbortSignal.timeout(10000)]),
        });
        if (check.signal.aborted) return;
        if (res.status === 401) return leave();
        if (!res.ok) throw Error();
        const data = await res.json();
        if (check.signal.aborted) return;
        const id = realm === 'vendor' ? data.vendor?.id : data.user?.userId;
        if (!data.authenticated || !id) throw Error();
        const next = JSON.stringify([id, data.user?.organizationId]);
        if (identity && identity !== next) return leave();
        identity = next;
        setReady(true);
        setFailed(false);
      } catch {
        if (!check.signal.aborted) setFailed(true);
      }
    };
    // Only this protected SPA's own API can invalidate its session.
    const guardedFetch: typeof fetch = async (input, init) => {
      const res = await original(input, init);
      if (res.status === 401 && !leaving && res.url) {
        const url = new URL(res.url);
        if (url.origin === location.origin && (url.pathname.startsWith('/api/' + realm + '/') ||
            (url.pathname === '/api/notifications' && url.searchParams.get('realm') === realm))) leave();
      }
      return res;
    };
    window.fetch = guardedFetch;
    const storage = (event: StorageEvent) => { if (event.key === key(realm) && event.newValue) leave(); };
    const hide = () => { document.documentElement.style.visibility = 'hidden'; };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        signingOut = false;
        setReady(false);
        document.documentElement.style.visibility = '';
        void verify();
      }
    };
    const visible = () => { if (!document.hidden) void verify(); };
    // Logout revokes the cookie and disconnects the notification socket before
    // the redirect. Avoid a redundant /me request against that revoked session.
    const onLogout = (event: Event) => {
      signingOut = (event as CustomEvent<boolean>).detail === true;
      if (signingOut) current?.abort();
      else void verify();
    };
    const invalidated = () => { setReady(false); void verify(); };
    const timer = window.setInterval(visible, 30000);
    window.addEventListener('storage', storage);
    window.addEventListener(logoutEvent(realm), onLogout);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    window.addEventListener('focus', verify);
    window.addEventListener('online', verify);
    window.addEventListener('nextrade:' + realm + '-session-invalidated', invalidated);
    document.addEventListener('visibilitychange', visible);
    void verify();
    return () => {
      leaving = true;
      current?.abort();
      if (window.fetch === guardedFetch) window.fetch = original;
      window.clearInterval(timer);
      window.removeEventListener('storage', storage);
      window.removeEventListener(logoutEvent(realm), onLogout);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('focus', verify);
      window.removeEventListener('online', verify);
      window.removeEventListener('nextrade:' + realm + '-session-invalidated', invalidated);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [realm]);
  return <>
    {failed && <p role="alert" className="bg-amber-100 p-3 text-amber-950">Unable to verify your session. Check your connection. <button type="button" className="underline" onClick={() => window.location.reload()}>Try again</button></p>}
    {ready ? children : !failed && <p role="status">Checking your session…</p>}
  </>;
}
