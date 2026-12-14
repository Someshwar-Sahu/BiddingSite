import { BrandMark } from '../components/BrandMark';
import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom';
import { AuctionsManager } from './pages/AuctionsManager';
import { ClientsManager } from './pages/ClientsManager';
import { RegistrationManager } from './pages/RegistrationManager';
import { CompanyEmployees } from './pages/CompanyEmployees';
import { VendorsManager } from './pages/VendorsManager';
import { AuctionBuilder } from './pages/AuctionBuilder';
import { BillingSettings } from './pages/BillingSettings';
import { AdminFeeWorkspace } from '../components/FeeWorkspace';
import { BillingNavigation, QuotationWorkspace } from '../components/QuotationWorkspace';
import { RefundWorkspace } from '../components/RefundWorkspace';
import {AdminPayments,AdminTokens} from './pages/FinancialWorkspaces';
import {PayLaterWorkspace} from '../components/PayLaterWorkspace';
import { NotificationBell } from '../components/NotificationBell';
import { AdminLogin } from './AdminLogin';
import { AdminSetup } from './AdminSetup';

const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } catch (_) {}
    window.location.href = '/admin/login';
  };

  const isNavActive = (path: string) => {
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc]">
      {/* TOP ENTERPRISE DESK NAV */}
      <header className="bg-[#1e2238] border-b border-slate-800 text-white sticky top-0 z-40">
        <div className="mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6 lg:grid-cols-[auto_minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <Link to="/admin/auctions" className="flex min-w-0 items-center gap-2.5 hover:opacity-90">
              <BrandMark/>
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight text-white">NexTrade Auctions</span>
                <span className="-mt-0.5 hidden truncate font-mono text-[10px] font-medium text-blue-400 sm:block">Enterprise Operations Desk</span>
              </div>
            </Link>
          </div>

          <nav aria-label="Admin navigation" className="col-span-2 row-start-2 flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap rounded-xl border border-slate-700/60 bg-slate-800/80 p-1.5 text-xs font-semibold lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:justify-self-center">
            <Link
              to="/admin/auctions"
              className={`px-3.5 py-1.5 rounded-lg transition-all font-bold flex items-center gap-1.5 ${
                isNavActive('/admin/auctions')
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <span>📋</span> Auctions Desk
            </Link>
            <Link
              to="/admin/auction-editor"
              className={`px-3.5 py-1.5 rounded-lg transition-all font-bold flex items-center gap-1.5 ${
                isNavActive('/admin/auction-editor')
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <span>➕</span> Builder
            </Link>
            <Link
              to="/admin/clients"
              className={`px-3.5 py-1.5 rounded-lg transition-all font-bold flex items-center gap-1.5 ${
                isNavActive('/admin/clients')
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <span>🏢</span> Clients
            </Link>
            <Link
              to="/admin/registrations"
              aria-current={isNavActive('/admin/registrations')?'page':undefined}
              className={`px-3.5 py-1.5 rounded-lg font-bold flex items-center gap-1.5 ${isNavActive('/admin/registrations')?'bg-blue-600 text-white shadow-sm':'text-slate-300 hover:text-white hover:bg-slate-700/60'}`}
            >
              <span aria-hidden="true">📝</span> Registrations
            </Link>
            <Link
              to="/admin/vendors"
              className={`px-3.5 py-1.5 rounded-lg transition-all font-bold flex items-center gap-1.5 ${
                isNavActive('/admin/vendors')
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
              }`}
            >
              <span>👥</span> Vendor KYC
            </Link>
            <Link to="/admin/billing/quotations" aria-current={location.pathname.startsWith('/admin/billing/')?'location':undefined}
              className={`rounded-lg px-3.5 py-1.5 font-bold ${location.pathname.startsWith('/admin/billing/')?'bg-blue-600 text-white':'text-slate-300 hover:text-white'}`}>
              Billing
            </Link>
          </nav>

          <div role="group" aria-label="Admin notifications and account" className="col-start-2 row-start-1 flex items-center gap-2 whitespace-nowrap text-xs lg:col-start-3">
            <NotificationBell realm="admin" onNavigate={(url) => navigate(url)} />
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-bold text-slate-300 transition-colors hover:bg-red-600 hover:text-white"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* MAIN BODY */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex-1 w-full">
        {location.pathname.startsWith('/admin/billing/')&&<BillingNavigation admin/>}
        <Routes>
          <Route path="/admin/auctions" element={<AuctionsManager />} />
          <Route path="/admin/auction-editor" element={<AuctionBuilder />} />
          <Route path="/admin/clients" element={<ClientsManager />} />
          <Route path="/admin/clients/:id/employees" element={<CompanyEmployees />} />
          <Route path="/admin/registrations" element={<RegistrationManager />} />
          <Route path="/admin/vendors" element={<VendorsManager />} />
          <Route path="/admin/billing/settings" element={<BillingSettings />} />
          <Route path="/admin/billing/fees" element={<AdminFeeWorkspace />} />
          <Route path="/admin/billing/quotations" element={<QuotationWorkspace admin/>} />
          <Route path="/admin/billing/payments" element={<AdminPayments/>} />
          <Route path="/admin/billing/pay-later" element={<PayLaterWorkspace admin/>} />
          <Route path="/admin/billing/pay-later/pending" element={<PayLaterWorkspace admin queue/>} />
          <Route path="/admin/billing/pay-later/company/:companyId" element={<PayLaterWorkspace admin/>} />
          <Route path="/admin/billing/refunds" element={<RefundWorkspace admin/>} />
          <Route path="/admin/billing/refunds/pending" element={<RefundWorkspace admin queue/>} />
          <Route path="/admin/billing/refunds/company/:companyId" element={<RefundWorkspace admin/>} />
          <Route path="/admin/billing/payments/pending" element={<AdminPayments queue/>} />
          <Route path="/admin/billing/payments/company/:companyId" element={<AdminPayments/>} />
          <Route path="/admin/billing/payments/company/:companyId/quote/:quoteId/:revision" element={<AdminPayments/>} />
          <Route path="/admin/billing/tokens" element={<AdminTokens/>} />
          <Route path="/admin/billing/tokens/company/:companyId" element={<AdminTokens/>} />
          <Route path="/admin/*" element={<Navigate to="/admin/auctions" replace />} />
        </Routes>
      </main>
    </div>
  );
};

export const AdminApp: React.FC = () => {
  const pathname = window.location.pathname;
  if (pathname === '/admin/setup') {
    return <AdminSetup />;
  }
  if (pathname === '/admin/login') {
    return <AdminLogin />;
  }

  return (
    <BrowserRouter>
      <AdminLayout />
    </BrowserRouter>
  );
};
