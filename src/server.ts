import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { AuctionRepository } from './auction-repository.js';
import { createPublicRouter } from './routes/public.routes.js';
import { createAdminCompaniesRouter } from './routes/admin-companies.routes.js';
import { createAdminBillingSettingsRouter } from './routes/admin-billing-settings.routes.js';
import { createAdminAuctionsRouter } from './routes/admin-auctions.routes.js';
import { createCustomerRequestsRouter } from './routes/customer-requests.routes.js';
import { createVendorPortalRouter } from './routes/vendor.routes.js';
import { createAuthRouter } from './routes/auth.routes.js';
import { createAdminRegistrationRouter, createPublicRegistrationRouter } from './routes/customer-registration.routes.js';
import { createEmployeeAccessRouter } from './employee-access.js';
import { createNotificationsRouter } from './notifications.js';
import {
  requireAdminAuth,
  requireCustomerAuth,
  requireVendorAuth,
  getAdminCount,
  parseCookies,
  validateSession,
} from './auth.js';
import { registerAuctionSockets, isVendorPresentInAuction } from './sockets/auction-socket.js';
import { startAuctionTicker } from './sockets/clock-ticker.js';
import { startNotificationEmails } from './notification-outbox.js';
import { createFeeRouter, startFeeLifecycle } from './routes/fee-agreements.routes.js';
import { createQuotationRouter } from './routes/quotations.routes.js';
import { createPaymentRouter } from './routes/payments.routes.js';
import {createAuctionFinanceRouter} from './routes/auction-finance.routes.js';
import {createRefundRouter} from './routes/refunds.routes.js';
import {createBillingOverviewRouter} from './routes/billing-overview.routes.js';
import {createVendorSecurityRouter,startVendorSecurityNotices} from './routes/vendor-security.routes.js';
import type {sendEmail} from './email-service.js';
import { publicBaseUrl } from './runtime-config.js';
import path from 'path';

export interface ServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: SocketIOServer;
}

export function createAuctionServer(db: Database.Database, vendorSecurityMail?: typeof sendEmail): ServerInstance {
  const app = express();
  const allowedOrigins = new Set([publicBaseUrl()]);
  if (process.env.NODE_ENV==='production' && process.env.BIND_HOST==='127.0.0.1' && process.env.NEXTRADE_MANAGED_PROXY==='ngrok') {
    // Ngrok appends the client address. Take only the adjacent address from the
    // loopback-bound agent, so client-supplied entries farther left are ignored.
    app.set('trust proxy',(address:string,hop:number)=>hop===0 && ['127.0.0.1','::ffff:127.0.0.1'].includes(address));
  }
  if (process.env.NODE_ENV!=='production') {
    const port=process.env.PORT||3000;
    for (const host of ['localhost','127.0.0.1']) {
      allowedOrigins.add(`http://${host}:${port}`);
      allowedOrigins.add(`http://${host}:5173`);
    }
  }
  if (process.env.NODE_ENV==='production' && process.env.NEXTRADE_TUNNEL==='off' && process.env.BIND_HOST==='127.0.0.1')
    allowedOrigins.add(`http://127.0.0.1:${process.env.PORT}`);
  const allowedOrigin = (origin: string | undefined): boolean => !origin || allowedOrigins.has(origin);
  app.use(cors({ origin(origin, cb) { cb(null, allowedOrigin(origin)); }, credentials: true }));
  // Cross-origin form submissions must not use a browser's session cookies to write data.
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin &&
        !allowedOrigin(req.headers.origin)) return res.status(403).json({error: 'Untrusted browser origin.'});
    next();
  });
  const json=express.json({limit:'1mb'});
  app.use((req,res,next)=>{
    // The authenticated business route owns the larger, bounded logo body.
    if (req.method==='PUT' && /^\/api\/admin\/billing\/settings\/business\/?$/i.test(req.path)) return next();
    json(req,res,next);
  });

  // Global Anti-Cache Middleware (Forces fresh auth validation on browser Back/Forward)
  app.use((_req, res, next) => {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  // Realm 1 Firewall: Intercept and guard all /admin paths before static assets
  app.use('/admin', (req, res, next) => {
    if (req.path === '/setup') {
      if (getAdminCount(db) > 0) {
        return res.redirect('/admin/login');
      }
      return next();
    }
    if (req.path === '/login') {
      if (getAdminCount(db) === 0) {
        return res.redirect('/admin/setup');
      }
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies['nta_admin_session'];
      if (token && validateSession(db, token, 'admin')) {
        return res.redirect('/admin/auctions');
      }
      return next();
    }
    requireAdminAuth(db)(req, res, next);
  });

  // Realm 2 Firewall: Intercept and guard all /customer paths before static assets
  app.use('/customer', (req, res, next) => {
    if (['/setup-password','/register','/verify-email','/account-status'].includes(req.path)) {
      return next();
    }
    if (req.path === '/login') {
      const cookies = parseCookies(req.headers.cookie);
      const token = cookies['nta_customer_session'];
      if (token && validateSession(db, token, 'customer')) {
        return res.redirect('/customer/dashboard');
      }
      return next();
    }
    requireCustomerAuth(db)(req, res, next);
  });

  // Realm 3 Firewall: Intercept and guard all /vendor paths before static assets
  app.use('/vendor', (req, res, next) => {
    const publicVendorPaths = ['/login','/register','/onboard','/setup-pin','/forgot-pin','/reset-pin','/verify-recovery-email'];
    if (publicVendorPaths.includes(req.path)) {
      // If visiting /login without any setup action and session exists, redirect to dashboard
      if (req.path === '/login' && !req.query.token && !req.query.key && !req.query.next) {
        const cookies = parseCookies(req.headers.cookie);
        const token = cookies['nta_vendor_session'];
        if (token && validateSession(db, token, 'vendor')) {
          return res.redirect('/vendor/dashboard');
        }
      }
      return next();
    }
    requireVendorAuth(db)(req, res, next);
  });

  // Serve Vite React build output without directory index hijacking
  app.get(['/finance','/finance.html'],(_req,res)=>{
    res.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'");
    res.set('X-Robots-Tag','noindex, nofollow');
    res.sendFile(path.resolve('dist/client/finance.html'));
  });
  app.use(express.static('dist/client', { index: false }));

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: Array.from(allowedOrigins), credentials: true },
    allowRequest: (req, callback) => callback(null, allowedOrigin(req.headers.origin)),
  });

  const repo = new AuctionRepository(db);

  // Mount modular route groups
  app.use('/api', createAuthRouter(db, io));
  app.use('/api', createVendorSecurityRouter(db,io,vendorSecurityMail));
  app.use('/api', createPublicRegistrationRouter(db));
  app.use('/api', createNotificationsRouter(db, io));
  app.use('/api', createFeeRouter(db,io));
  app.use('/api', createQuotationRouter(db,io));
  app.use('/api', createPaymentRouter(db,io));
  app.use('/api',createAuctionFinanceRouter(db,io));
  app.use('/api',createRefundRouter(db,io));
  app.use('/api',createBillingOverviewRouter(db));
  app.use('/', createPublicRouter(repo, db));
  app.use('/api/admin/billing/settings', requireAdminAuth(db), createAdminBillingSettingsRouter(db,io));
  app.use('/api/admin', requireAdminAuth(db), createAdminCompaniesRouter(db));
  app.use('/api/admin', requireAdminAuth(db), createAdminRegistrationRouter(db));
  app.use('/api/admin', requireAdminAuth(db), createEmployeeAccessRouter(db, io));
  app.use('/api/admin', requireAdminAuth(db), createAdminAuctionsRouter(db, repo, io));
  app.use('/api/vendor', createVendorPortalRouter(db, isVendorPresentInAuction));
  app.use('/api', createCustomerRequestsRouter(db, io));

  // Explicit error responses keep malformed input from leaking stack traces or
  // submitted request bodies through Express's default development error page.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError && 'body' in err)
      return res.status(400).json({error:'Invalid JSON request body.'});
    if (err?.type === 'entity.too.large')
      return res.status(413).json({error:'Request exceeds the allowed size.'});
    if (err?.type === 'encoding.unsupported')
      return res.status(415).json({error:'This request does not support compressed body encoding.'});
    console.error('Unhandled request error:', err instanceof Error ? err.message : 'Unknown error');
    return res.status(500).json({error:'Internal server error.'});
  });

  // Mount real-time WebSockets
  registerAuctionSockets(io, db, repo);

  // Start 1-second countdown clock ticker
  const ticker = startAuctionTicker(io, db);
  httpServer.on('close', () => clearInterval(ticker));
  httpServer.on('close', startNotificationEmails(db));
  httpServer.on('close', startFeeLifecycle(db,io));
  httpServer.on('close', startVendorSecurityNotices(db,vendorSecurityMail));

  return { app, httpServer, io };
}
