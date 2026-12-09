import React, { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useNavigate } from 'react-router-dom';
import { CustomerDashboard } from './pages/CustomerDashboard';
import { TenderCreationWizard } from './pages/TenderCreationWizard';
import { CustomerAuctionDetail } from './pages/CustomerAuctionDetail';
import { NotificationBell } from '../components/NotificationBell';
import { Organization } from '../types/procurement';
import { CustomerLogin } from './CustomerLogin';
import { CustomerRegistration, CustomerRegistrationStatus } from './CustomerRegistration';
import { CustomerSetupPassword } from './pages/CustomerSetupPassword';
import { customerSessionInvalidated } from '../hooks/useNotifications';

const CustomerLayout: React.FC = () => {
  const [org, setOrg] = useState<Organization | null>(null);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    fetch('/api/customer/profile')
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d?.organization) setOrg(d.organization);
      })
      .catch(() => {});
  }, []);

  const handleLogout = async () => {
    setLogoutPending(true);
    setLogoutError('');
    try {
      const response = await fetch('/api/customer/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Sign-out failed');
      window.location.replace('/customer/login');
    } catch {
      setLogoutError('Unable to sign out. Please try again.');
      setLogoutPending(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc]">
      {/* TOP ENTERPRISE BANNER */}
      <header className="bg-[#1e2238] border-b border-slate-800 text-white sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link to="/customer/dashboard" className="flex items-center gap-2">
              <span className="bg-blue-600 text-white font-black text-xs px-2.5 py-1 rounded tracking-wider">NTA</span>
              <div>
                <span className="text-sm font-bold text-white tracking-tight block">NexTrade Auctions</span>
                <span className="text-[10px] text-slate-400 block -mt-1 font-mono">Corporate Buyer Command Center</span>
              </div>
            </Link>
            {org && (
              <div className="hidden md:flex items-center gap-1.5 pl-4 border-l border-slate-700 text-xs text-slate-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span className="font-semibold">{org.name}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <NotificationBell realm="customer" onNavigate={(url) => navigate(url)} />
            <Link
              to="/customer/request-tender"
              className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
            >
              <span>➕</span> New Tender Intake
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              disabled={logoutPending}
              className="bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-red-200 border border-slate-700 font-bold px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              {logoutPending ? 'Signing out…' : 'Sign Out'}
            </button>
          </div>
        </div>
      </header>
      {logoutError && <p role="alert" className="px-4 py-2 text-red-800">{logoutError}</p>}

      {/* MAIN BODY */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex-1 w-full">
        <Routes>
          <Route path="/customer/dashboard" element={<CustomerDashboard />} />
          <Route path="/customer/request-tender" element={<TenderCreationWizard />} />
          <Route path="/customer/auctions/:id" element={<CustomerAuctionDetail />} />
          <Route path="/customer/*" element={<Navigate to="/customer/dashboard" replace />} />
        </Routes>
      </main>
    </div>
  );
};

const CustomerSessionGate: React.FC = () => {
  const identity = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let request: AbortController | undefined;
    const verify = async () => {
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const res = await fetch('/api/customer/me', { signal: current.signal });
        if (current.signal.aborted) return;
        if (res.status === 401) {
          setReady(false);
          window.location.replace('/customer/login');
          return;
        }
        if (!res.ok) throw new Error('Session verification failed');
        const { user } = await res.json();
        if (current.signal.aborted) return;
        const next = JSON.stringify([user.userId, user.organizationId]);
        if (identity.current && identity.current !== next) {
          setReady(false);
          window.location.replace('/customer/dashboard');
          return;
        }
        identity.current = next;
        setFailed(false);
        setReady(true);
      } catch {
        if (current.signal.aborted) return;
        setReady(false);
        setFailed(true);
      }
    };
    const invalidate = () => { setReady(false); void verify(); };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) invalidate();
    };
    void verify();
    window.addEventListener('focus', verify);
    window.addEventListener('pageshow', restore);
    window.addEventListener(customerSessionInvalidated, invalidate);
    return () => {
      request?.abort();
      window.removeEventListener('focus', verify);
      window.removeEventListener('pageshow', restore);
      window.removeEventListener(customerSessionInvalidated, invalidate);
    };
  }, []);

  if (!ready) return failed
    ? <p role="alert">Unable to verify your session. <button type="button" onClick={() => window.location.reload()}>Try again</button></p>
    : <p role="status">Checking your buyer session…</p>;
  return <CustomerLayout />;
};

export const CustomerApp: React.FC = () => {
  const pathname = window.location.pathname;
  if (pathname === '/customer/login') {
    return <CustomerLogin />;
  }
  if (pathname === '/customer/register') return <CustomerRegistration />;
  if (pathname === '/customer/account-status') return <CustomerRegistrationStatus />;
  if (pathname === '/customer/verify-email') return <CustomerRegistrationStatus verification />;
  if (pathname === '/customer/setup-password') {
    return <CustomerSetupPassword />;
  }

  return (
    <BrowserRouter>
      <CustomerSessionGate />
    </BrowserRouter>
  );
};
