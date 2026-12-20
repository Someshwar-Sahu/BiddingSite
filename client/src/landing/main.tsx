import React from 'react';
import ReactDOM from 'react-dom/client';
import { LandingPage } from './LandingPage';
import { LegalPage, TermsDirectory } from '../components/SupportPages';

const path=window.location.pathname.replace(/\/$/,'');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {path==='/terms'?<TermsDirectory/>:
      path==='/terms/customer'?<LegalPage kind="customer-terms"/>:
      path==='/terms/vendor'?<LegalPage kind="vendor-terms"/>:
      path==='/terms/archive'?<LegalPage kind="terms"/>:
      path==='/privacy/archive'?<LegalPage kind="privacy-archive"/>:
      path.startsWith('/legal/archive/')?<LegalPage kind="terms" archiveVersion={path.slice('/legal/archive/'.length)}/>:
      path==='/privacy'?<LegalPage kind="privacy"/>:<LandingPage/>}
  </React.StrictMode>
);

