import {VendorAccount,VendorForgotPin,VendorResetPin} from './VendorSecurity';
import React from 'react';
import { PortalSession } from '../components/PortalSession';
import ReactDOM from 'react-dom/client';
import { VendorBiddingApp } from './VendorBiddingApp';
import { VendorDashboardApp } from './VendorDashboardApp';
import { VendorLogin } from './VendorLogin';
import { VendorOnboarding } from './VendorOnboarding';

const RootApp: React.FC = () => {
  const path = window.location.pathname;
  if(path==='/vendor/account') return <PortalSession realm="vendor"><VendorAccount/></PortalSession>;
  if(path==='/vendor/forgot-pin') return <VendorForgotPin/>;
  if(path==='/vendor/reset-pin') return <VendorResetPin/>;
  if(path==='/vendor/verify-recovery-email') return <VendorResetPin verifyEmail/>;

  if (path === '/vendor/login') {
    return <VendorLogin />;
  }

  if (path === '/vendor/onboard' || path === '/vendor/register' || path === '/vendor/setup-pin') {
    return <VendorOnboarding />;
  }

  if (path === '/vendor' || path.startsWith('/vendor/')) {
    return <PortalSession realm="vendor"><VendorDashboardApp /></PortalSession>;
  }

  return <PortalSession realm="vendor"><VendorBiddingApp /></PortalSession>;
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>
);
