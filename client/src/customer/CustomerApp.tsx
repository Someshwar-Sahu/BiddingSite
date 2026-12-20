import { BrandMark } from '../components/BrandMark';
import React, { useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { HelpCenter } from '../components/SupportPages';
import { CustomerDashboard } from './pages/CustomerDashboard';
import { TenderCreationWizard } from './pages/TenderCreationWizard';
import { CustomerAuctionDetail } from './pages/CustomerAuctionDetail';
import { NotificationBell } from '../components/NotificationBell';
import { Organization } from '../types/procurement';
import { CustomerLogin } from './CustomerLogin';
import { CustomerRegistration, CustomerRegistrationStatus } from './CustomerRegistration';
import { CustomerSetupPassword } from './pages/CustomerSetupPassword';
import { customerSessionInvalidated } from '../hooks/useNotifications';
import { FeeWorkspace } from '../components/FeeWorkspace';
import { QuotationWorkspace } from '../components/QuotationWorkspace';
import { BillingLayout, useWorkspaceHeader } from '../components/WorkspaceLayout';
import { BillingOverview } from '../components/BillingOverview';
import { RefundWorkspace } from '../components/RefundWorkspace';
import {PayLaterWorkspace} from '../components/PayLaterWorkspace';
import {PaymentWorkspace,TokenWorkspace} from '../components/PaymentWorkspace';

const CustomerLayout: React.FC<{ agreed:boolean; onAgreed:()=>void }> = ({agreed,onAgreed}) => {
  const [org, setOrg] = useState<Organization | null>(null);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const navigate = useNavigate();
  const {pathname} = useLocation();
  const {shell,header}=useWorkspaceHeader();
  const billingHome = agreed?'/customer/billing/overview':'/customer/billing';
  const inBilling = pathname==='/customer/billing'||pathname.startsWith('/customer/billing/');
  const portalLink = 'inline-flex min-h-10 items-center rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-300';
  const navClass = (active:boolean)=>portalLink+(active?' bg-blue-700 text-white':' text-slate-200 hover:bg-slate-800 hover:text-white');

  useEffect(() => {
    if (!agreed) return;
    fetch('/api/customer/profile')
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => {
        if (d?.organization) setOrg(d.organization);
      })
      .catch(() => {});
  }, [agreed]);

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
    <div ref={shell} className="min-h-screen flex flex-col bg-app">
      <header ref={header} className="bg-navy border-b border-slate-800 text-white sticky top-0 z-40">
        <div className="max-w-7xl mx-auto grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 px-3 py-2 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:gap-x-5">
          <div className="flex items-center gap-3">
            <Link to={agreed?'/customer/dashboard':'/customer/billing'} className="flex items-center gap-2">
              <BrandMark/>
              <div>
                <span className="text-sm font-bold text-white tracking-tight block">NexTrade Auctions</span>
                <span className="text-xs text-slate-400 block">Buyer portal</span>
              </div>
            </Link>
            {org && (
              <div className="hidden min-w-0 border-l border-slate-700 pl-3 text-xs text-slate-300 xl:block">
                <span title={org.name} className="block truncate font-semibold">{org.name}</span>
              </div>
            )}
          </div>

          <nav aria-label="Buyer navigation" className="col-span-2 row-start-2 flex flex-wrap items-center gap-1 border-t border-slate-700 pt-2 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:border-0 lg:pt-0">
            {agreed && <Link to="/customer/dashboard" aria-current={pathname==='/customer/dashboard'?'page':pathname.startsWith('/customer/auctions/')||pathname==='/customer/request-tender'?'location':undefined}
              className={navClass(!inBilling)}>Procurement Dashboard</Link>}
            <Link to={billingHome} aria-current={inBilling?(pathname===billingHome?'page':'location'):undefined}
              className={navClass(inBilling)}>Billing</Link>
          </nav>
          <div className="col-start-2 row-start-1 flex items-center gap-1 lg:col-start-3" role="group" aria-label="Notifications and account">
            <Link to="/customer/help" className="rounded-lg px-2 py-2 text-sm font-semibold text-white hover:bg-slate-800">Help</Link>
            <NotificationBell realm="customer" onNavigate={(url) => navigate(url)} />
            <button
              type="button"
              onClick={handleLogout}
              disabled={logoutPending}
              className="min-h-10 whitespace-nowrap rounded-lg px-2 text-sm font-semibold text-slate-200 hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-300"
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
          <Route path="/customer/help" element={<HelpCenter realm="customer"/>} />
          <Route path="/customer/billing/*" element={<BillingLayout agreed={agreed}><Routes>
            <Route index element={<FeeWorkspace onAgreed={onAgreed}/>} />
            {agreed&&<Route path="overview" element={<BillingOverview/>} />}
            {agreed&&<Route path="quotations" element={<QuotationWorkspace/>} />}
            {agreed&&<Route path="payments" element={<PaymentWorkspace/>} />}
            {agreed&&<Route path="pay-later" element={<PayLaterWorkspace/>} />}
            {agreed&&<Route path="refunds" element={<RefundWorkspace/>} />}
            {agreed&&<Route path="tokens" element={<TokenWorkspace/>} />}
            <Route path="*" element={<Navigate to="/customer/billing" replace/>} />
          </Routes></BillingLayout>} />
          {agreed && <Route path="/customer/dashboard" element={<CustomerDashboard />} />}
          {agreed && <Route path="/customer/request-tender" element={<TenderCreationWizard />} />}
          {agreed && <Route path="/customer/auctions/:id" element={<CustomerAuctionDetail />} />}
          <Route path="/customer/*" element={<Navigate to={agreed?'/customer/dashboard':'/customer/billing'} replace />} />
        </Routes>
      </main>
    </div>
  );
};

const CustomerSessionGate: React.FC = () => {
  const identity = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [agreed,setAgreed] = useState(false);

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
        const { user,companyFeeAgreed } = await res.json();
        if (current.signal.aborted) return;
        const next = JSON.stringify([user.userId, user.organizationId]);
        if (identity.current && identity.current !== next) {
          setReady(false);
          window.location.replace('/customer/dashboard');
          return;
        }
        identity.current = next;
        setAgreed(companyFeeAgreed===true);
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
  return <CustomerLayout agreed={agreed} onAgreed={()=>setAgreed(true)} />;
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
