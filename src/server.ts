import {resumeVisits} from './participation.js';
import {createVendorSecurityRouter,startVendorSecurityNotices} from './routes/vendor-security.routes.js';
import type {sendEmail} from './email-service.js';
import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import Database from 'better-sqlite3';
import { AuctionRepository } from './auction-repository.js';
import { createPublicRouter } from './routes/public.routes.js';
import { createAdminCompaniesRouter } from './routes/admin-companies.routes.js';
import {registerRouter} from './routes/register.routes.js';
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
import {startReports} from './settlement-reports.js';
import {recoverSchedules,startSupplierUpdates} from './schedule-changes.js';
import {monitorAccess} from './access-monitor.js';
import path from 'path';

export interface ServerInstance {
  app: express.Express;
  httpServer: http.Server;
  io: SocketIOServer;
}

import {enabledType} from './auction-lifecycle.js';
import {enquiryRouter} from './routes/enquiries.js';
import {adminBoundary,type AdminAccess} from './admin-boundary.js';
import {loginChallenge} from './login-challenge.js';
import {logOperation} from './operations-log.js';

export function createAuctionServer(db: Database.Database, vendorSecurityMail?:typeof sendEmail,admin?:AdminAccess): ServerInstance & {adminServer?:http.Server} {
  const app = express();
  app.use((_req,res,next)=>{
    res.once('finish',()=>{
      if(res.statusCode>=500)logOperation({event:'application',status:'error',code:res.statusCode});
    });
    next();
  });
  const attachAdmin=admin && adminBoundary(app,admin);
  const allowedOrigins = new Set(process.env.NODE_ENV==='production'
    ? ['http://127.0.0.1:'+(process.env.PORT||'3000')]
    : ['http://localhost:3000', 'http://127.0.0.1:3000',
    'http://localhost:5173', 'http://127.0.0.1:5173']);
  if (process.env.APP_BASE_URL) {
    try { allowedOrigins.add(new URL(process.env.APP_BASE_URL).origin); } catch { /* config validated elsewhere */ }
  }
  if(admin)allowedOrigins.add(admin.origin);
  const allowedOrigin = (origin: string | undefined): boolean => !origin || allowedOrigins.has(origin);
  app.use(cors({ origin(origin, cb) { cb(null, allowedOrigin(origin)); }, credentials: true }));
  // Cross-origin form submissions must not use a browser's session cookies to write data.
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && req.headers.origin &&
        !allowedOrigin(req.headers.origin)) return res.status(403).json({error: 'Untrusted browser origin.'});
    next();
  });
  app.use('/api/enquiries',enquiryRouter());
  app.use(express.json({limit: '1mb'}));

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

  app.use(['/admin','/customer','/vendor','/observer','/auction','/live-auction','/help/:realm','/api'],(_req,res,next)=>{
    res.set('X-Robots-Tag','noindex, nofollow');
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
    const publicVendorPaths = ['/login', '/register', '/onboard', '/setup-pin','/forgot-pin','/reset-pin','/verify-recovery-email'];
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

  // HTML entry points must go through their own route handlers and session checks.
  app.use('/assets',express.static('dist/client/assets', {
    index:false,redirect:false,
    setHeaders(res,file){
      // Vite fingerprints scripts. portal.css has a fixed name and must revalidate.
      const name=path.basename(file);
      const fingerprinted=/-[A-Za-z0-9_-]{8}\.js$/.test(name);
      if(!fingerprinted && name!=='portal.css') return;
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      res.setHeader('Cache-Control',fingerprinted
        ? 'private, max-age=31536000, immutable'
        : 'private, no-cache, must-revalidate');
    },
  }));

  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: Array.from(allowedOrigins), credentials: true },
    allowRequest: (req, callback) => callback(null, allowedOrigin(req.headers.origin)),
  });

  const adminServer=attachAdmin?.(httpServer,io);
  const repo = new AuctionRepository(db);

  app.get('/api/availability',(req,res)=>{
    const check=req.query.check;
    if(typeof check!=='string'||!/^[a-f0-9-]{36}$/.test(check)) return res.sendStatus(400);
    res.setHeader('X-NexTrade-Check',check);
    res.status(204).end();
  });
  app.get('/api/auction-types', (_req,res) => {
    res.set('Cache-Control','no-store').json({sale:enabledType(db,'forward')});
  });
  app.use('/api',loginChallenge());
  app.use('/api', createAuthRouter(db, io));
  app.use('/api', createPublicRegistrationRouter(db));
  app.use('/api', createNotificationsRouter(db, io));
  app.use('/', createPublicRouter(repo, db, io));
  app.use('/api/admin/register', requireAdminAuth(db), registerRouter(db));
  app.use('/api/admin', requireAdminAuth(db), createAdminCompaniesRouter(db));
  app.use('/api/admin', requireAdminAuth(db), createAdminRegistrationRouter(db));
  app.use('/api/admin', requireAdminAuth(db), createEmployeeAccessRouter(db, io));
  app.use('/api/admin', requireAdminAuth(db), createAdminAuctionsRouter(db, repo, io));
  app.use('/api',createVendorSecurityRouter(db,io,vendorSecurityMail));
  app.use('/api/vendor', createVendorPortalRouter(db, isVendorPresentInAuction, io));
  app.use('/api', createCustomerRequestsRouter(db, io));

  // Explicit error responses keep malformed input from leaking stack traces or
  // submitted request bodies through Express's default development error page.
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError && 'body' in err)
      return res.status(400).json({error:'Invalid JSON request body.'});
    if (err?.type === 'entity.too.large')
      return res.status(413).json({error:'Request exceeds the allowed size.'});
    if(process.env.NODE_ENV!=='production')console.error('Unhandled request error:', err instanceof Error ? err.message : 'Unknown error');
    return res.status(500).json({error:'Internal server error.'});
  });

  // Mount real-time WebSockets
  resumeVisits(db);
  httpServer.on('close',startVendorSecurityNotices(db,vendorSecurityMail));
  registerAuctionSockets(io, db, repo);

  recoverSchedules(db);
  httpServer.on('close', startSupplierUpdates(db));
  httpServer.once('listening',()=>httpServer.on('close',monitorAccess(db)));
  const ticker = startAuctionTicker(io, db);
  httpServer.on('close', () => clearInterval(ticker));
  httpServer.on('close', startNotificationEmails(db));
  httpServer.on('close',startReports(db,io));

  return { app, httpServer, io,adminServer };
}
