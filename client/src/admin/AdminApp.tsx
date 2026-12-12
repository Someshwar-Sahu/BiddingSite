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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-y-2">
          <div className="flex items-center gap-3">
            <Link to="/admin/auctions" className="flex items-center gap-2.5 hover:opacity-90">
              <BrandMark/>
              <div>
                <span className="text-sm font-bold text-white tracking-tight block">NexTrade Auctions</span>
                <span className="text-[10px] text-blue-400 block -mt-0.5 font-mono font-medium">Enterprise Operations Desk</span>
              </div>
            </Link>
          </div>

          <nav aria-label="Admin navigation" className="order-last flex w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap bg-slate-800/80 p-1.5 rounded-xl text-xs font-semibold border border-slate-700/60 lg:order-none lg:w-auto">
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
            <Link to="/admin/billing/settings" aria-current={isNavActive('/admin/billing/settings')?'page':undefined}
              className={`rounded-lg px-3.5 py-1.5 font-bold ${isNavActive('/admin/billing/settings')?'bg-blue-600 text-white shadow-sm':'text-slate-300 hover:bg-slate-700/60 hover:text-white'}`}>
              Billing Settings
            </Link>
            <Link to="/admin/billing/fees" aria-current={isNavActive('/admin/billing/fees')?'page':undefined}
              className={`rounded-lg px-3.5 py-1.5 font-bold ${isNavActive('/admin/billing/fees')?'bg-blue-600 text-white':'text-slate-300 hover:text-white'}`}>
              Fee Agreements
            </Link>
          </nav>

          <div className="flex items-center gap-3 text-xs">
            <NotificationBell realm="admin" onNavigate={(url) => navigate(url)} />
            <button
              type="button"
              onClick={handleLogout}
              className="bg-slate-800 hover:bg-red-600 text-slate-300 hover:text-white font-bold px-3 py-1.5 rounded-lg border border-slate-700 transition-colors cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* MAIN BODY */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex-1 w-full">
        <Routes>
          <Route path="/admin/auctions" element={<AuctionsManager />} />
          <Route path="/admin/auction-editor" element={<AuctionBuilder />} />
          <Route path="/admin/clients" element={<ClientsManager />} />
          <Route path="/admin/clients/:id/employees" element={<CompanyEmployees />} />
          <Route path="/admin/registrations" element={<RegistrationManager />} />
          <Route path="/admin/vendors" element={<VendorsManager />} />
          <Route path="/admin/billing/settings" element={<BillingSettings />} />
          <Route path="/admin/billing/fees" element={<AdminFeeWorkspace />} />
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
