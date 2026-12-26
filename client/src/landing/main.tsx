import React from 'react';
import ReactDOM from 'react-dom/client';
import { HelpCenter } from './HelpCenter';
import { LandingPage } from './LandingPage';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {/^\/(help|privacy)(\/|$)/.test(location.pathname)?<HelpCenter/>:<LandingPage/>}
  </React.StrictMode>
);

