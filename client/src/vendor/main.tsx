import React from 'react';
import ReactDOM from 'react-dom/client';
import { VendorBiddingApp } from './VendorBiddingApp';
import { VendorDashboardApp } from './VendorDashboardApp';
import { VendorLogin } from './VendorLogin';
import { VendorOnboarding } from './VendorOnboarding';
import {VendorAccount,VendorForgotPin,VendorResetPin} from './VendorSecurity';
import {HelpCenter} from '../components/SupportPages';

const RootApp: React.FC = () => {
  const path = window.location.pathname;

  if (path === '/vendor/login') {
    return <VendorLogin />;
  }
  if (path === '/vendor/account') return <VendorAccount/>;
  if (path === '/vendor/help') return <main className="min-h-screen bg-app text-ink">
    <nav aria-label="Supplier workspace" className="bg-navy px-5 py-3 text-white">
      <a className="font-semibold underline underline-offset-2" href="/vendor/dashboard">Back to Supplier Hub</a>
    </nav>
    <HelpCenter realm="vendor"/>
  </main>;
  if (path === '/vendor/forgot-pin') return <VendorForgotPin/>;
  if (path === '/vendor/reset-pin') return <VendorResetPin/>;
  if (path === '/vendor/verify-recovery-email') return <VendorResetPin verifyEmail/>;

  if (path === '/vendor/onboard' || path === '/vendor/register' || path === '/vendor/setup-pin') {
    return <VendorOnboarding />;
  }

  if (path === '/vendor' || path.startsWith('/vendor/')) {
    return <VendorDashboardApp />;
  }

  return <VendorBiddingApp />;
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>
);
