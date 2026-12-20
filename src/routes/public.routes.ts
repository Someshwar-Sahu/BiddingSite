import { settingVersion } from '../billing/settings-history.js';
import { helpArticles } from '../support-content.js';
import { legalDocuments, currentLegalDocuments, findLegalDocument } from '../legal-content.js';
import {renderLegalPdf} from '../legal-pdf.js';
import { vendorReturnPath } from '../vendor-return-path.js';
import { hasCompanyFee } from '../billing/company-fee-access.js';
import { requireCompanyFee } from './fee-agreements.routes.js';
import { resolveOnboardingType } from '../vendor-onboarding.js';
import path from 'path';
import fs from 'fs';
import { Router, Request, Response } from 'express';
import { registrationCookie } from '../customer-registration-auth.js';
import Database from 'better-sqlite3';
import { AuctionRepository, sanitizeLotsForVendor, parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';
import {mayUseOperationalInvitations} from '../billing/auction-finance.js';
import { generateAuctionSettlementPdfFromDb } from '../report-generator.js';
import {
  requireAdminAuth,
  requireCustomerAuth,
  requireVendorAuth,
  getAdminCount,
  parseCookies,
  validateSession,
  sessionCookie,
} from '../auth.js';

export function createPublicRouter(repo: AuctionRepository, db: Database.Database): Router {
  const router = Router();

  router.get('/api/legal/terms', (_req,res)=>res.json(legalDocuments.terms));
  router.get('/api/legal/customer-terms', (_req,res)=>res.json(currentLegalDocuments.customer));
  router.get('/api/legal/vendor-terms', (_req,res)=>res.json(currentLegalDocuments.vendor));
  router.get('/api/legal/privacy', (_req,res)=>res.json(currentLegalDocuments.privacy));
  router.get('/api/legal/archive/:version', (req,res)=>{
    const document=findLegalDocument(req.params.version);
    if (!document) return res.status(404).json({error:'Document version not found.'});
    return res.json(document);
  });
  router.get('/api/legal/document/:version/pdf', async(req,res,next)=>{
    const document=findLegalDocument(req.params.version);
    if (!document) return res.status(404).json({error:'Document version not found.'});
    try {
      const digest=settingVersion(db,'business')?.logo_digest;
      const logo=digest?db.prepare('SELECT png FROM billing_logo_assets WHERE digest=?').pluck().get(digest):undefined;
      const pdf=await renderLegalPdf(document,Buffer.isBuffer(logo)?logo:undefined);
      return res.attachment('NexTrade-'+document.version+'.pdf').type('application/pdf').send(pdf);
    } catch(error) {return next(error);}
  });
  router.get('/api/admin/help', requireAdminAuth(db), (_req,res)=>res.json(helpArticles.admin));
  router.get('/api/customer/help', requireCustomerAuth(db), (req,res)=>{
    const organization = (req as typeof req & {customerOrgId?:string}).customerOrgId;
    res.json(hasCompanyFee(db,organization) ? helpArticles.customer : helpArticles.customer.slice(0,2));
  });
  router.get('/api/vendor/help', requireVendorAuth(db), (_req,res)=>res.json(helpArticles.vendor));

  router.get('/api/branding', (_req,res)=>{
    const digest=settingVersion(db,'business')?.logo_digest;
    res.setHeader('Cache-Control','public, no-cache');
    res.json({logoUrl:digest?'/api/branding/logo/'+digest:null});
  });
  router.get('/api/branding/logo/:digest',(req,res)=>{
    const digest=String(req.params.digest);
    const png=/^[a-f0-9]{64}$/.test(digest) && db.prepare(`SELECT png FROM billing_logo_assets
      WHERE digest=? AND digest=(SELECT logo_digest FROM billing_setting_versions
        WHERE kind='business' AND organization_id IS NULL ORDER BY revision DESC LIMIT 1)`).pluck().get(digest);
    if (!Buffer.isBuffer(png)) return res.sendStatus(404);
    res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
    res.type('image/png').send(png);
  });

  // Health check
  router.get('/health', (_req, res) => {
    res.json({ status: 'healthy', timestamp: new Date().toISOString(),
      ...(process.env.NEXTRADE_INSTANCE_ID?{instance:process.env.NEXTRADE_INSTANCE_ID}:{}) });
  });

  // ==========================================
  // REALM 1: ADMIN OPERATIONS DESK (ISOLATED)
  // ==========================================
  const sendAdminBundle = (_req: any, res: any) => {
    const viteDistTop = path.resolve('dist/client/admin.html');
    const viteDistNested = path.resolve('dist/client/client/admin.html');
    if (fs.existsSync(viteDistTop)) return res.sendFile(viteDistTop);
    if (fs.existsSync(viteDistNested)) return res.sendFile(viteDistNested);
    res.status(500).send('Admin React bundle not found. Please run: npm run build:client');
  };

  const sendCustomerBundle = (_req: any, res: any) => {
    const viteDistTop = path.resolve('dist/client/customer.html');
    const viteDistNested = path.resolve('dist/client/client/customer.html');
    if (fs.existsSync(viteDistTop)) return res.sendFile(viteDistTop);
    if (fs.existsSync(viteDistNested)) return res.sendFile(viteDistNested);
    res.status(500).send('Customer React bundle not found. Please run: npm run build:client');
  };

  const sendLandingBundle = (_req: any, res: any) => {
    const viteDistTop = path.resolve('dist/client/index.html');
    const viteDistNested = path.resolve('dist/client/client/index.html');
    if (fs.existsSync(viteDistTop)) return res.sendFile(viteDistTop);
    if (fs.existsSync(viteDistNested)) return res.sendFile(viteDistNested);
    res.redirect('/admin/auctions');
  };

  router.get('/admin/setup', (req, res) => {
    if (getAdminCount(db) > 0) {
      return res.redirect('/admin/login');
    }
    return sendAdminBundle(req, res);
  });

  router.get('/admin/login', (req, res) => {
    if (getAdminCount(db) === 0) {
      return res.redirect('/admin/setup');
    }
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies['nta_admin_session'];
    if (token && validateSession(db, token, 'admin')) {
      return res.redirect('/admin/auctions');
    }
    return sendAdminBundle(req, res);
  });

  // Guard all admin page views with requireAdminAuth
  const adminAuth = requireAdminAuth(db);

  router.get('/admin', adminAuth, (_req, res) => res.redirect('/admin/auctions'));
  router.get('/admin/auctions', adminAuth, sendAdminBundle);
  router.get('/admin/auction-editor', adminAuth, sendAdminBundle);
  router.get('/admin/auctions/:auctionId/edit', adminAuth, sendAdminBundle);
  router.get('/admin/clients', adminAuth, sendAdminBundle);
  router.get('/admin/clients/:id/employees', adminAuth, sendAdminBundle);
  router.get('/admin/registrations', adminAuth, sendAdminBundle);
  router.get('/admin/vendors', adminAuth, sendAdminBundle);
  router.get('/admin/help', adminAuth, sendAdminBundle);
  router.get('/admin/billing/settings', adminAuth, sendAdminBundle);
  router.get(['/admin/settings','/admin/settings/:section','/admin/billing','/admin/billing/companies',
    '/admin/billing/companies/:companyId'],adminAuth,sendAdminBundle);
  router.get('/admin/billing/fees', adminAuth, sendAdminBundle);
  router.get('/admin/billing/quotations', adminAuth, sendAdminBundle);
  router.get(['/admin/billing/payments','/admin/billing/tokens'], adminAuth, sendAdminBundle);
  router.get(['/admin/billing/pay-later','/admin/billing/pay-later/pending','/admin/billing/pay-later/company/:companyId'],adminAuth,sendAdminBundle);
  router.get(['/admin/billing/refunds','/admin/billing/refunds/pending','/admin/billing/refunds/company/:companyId'],adminAuth,sendAdminBundle);
  router.get(['/admin/billing/payments/pending','/admin/billing/payments/company/:companyId',
    '/admin/billing/payments/company/:companyId/quote/:quoteId/:revision','/admin/billing/tokens/company/:companyId'],
    adminAuth,sendAdminBundle);

  // ==========================================
  // REALM 2: CORPORATE BUYER WORKSPACE (TENANT ISOLATED)
  // ==========================================
  router.get('/customer/login', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies['nta_customer_session'];
    if (token && validateSession(db, token, 'customer')) {
      return res.redirect('/customer/dashboard');
    }
    return sendCustomerBundle(req, res);
  });
  router.get('/customer/setup-password', sendCustomerBundle);
  router.get('/customer/register', sendCustomerBundle);
  router.get('/customer/account-status', sendCustomerBundle);
  router.get('/customer/verify-email', sendCustomerBundle);

  const customerAuth = requireCustomerAuth(db);

  router.get('/customer', customerAuth, (_req, res) => res.redirect('/customer/dashboard'));
  const companyFee = requireCompanyFee(db,true);
  router.get('/customer/billing', customerAuth, sendCustomerBundle);
  router.get('/customer/help', customerAuth, sendCustomerBundle);
  router.get('/customer/billing/overview', customerAuth, companyFee, sendCustomerBundle);
  router.get('/customer/billing/quotations', customerAuth, sendCustomerBundle);
  router.get(['/customer/billing/payments','/customer/billing/tokens'], customerAuth, companyFee, sendCustomerBundle);
  router.get('/customer/billing/pay-later',customerAuth,companyFee,sendCustomerBundle);
  router.get('/customer/billing/refunds',customerAuth,companyFee,sendCustomerBundle);
  router.get('/customer/dashboard', customerAuth, companyFee, sendCustomerBundle);
  router.get('/customer/request-tender', customerAuth, companyFee, sendCustomerBundle);
  router.get('/customer/auctions/:id', customerAuth, companyFee, sendCustomerBundle);
  router.get('/customer-request', (_req, res) => res.redirect('/customer/request-tender'));

  const sendObserverBundle = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const viteDistTop = path.resolve('dist/client/observer.html');
    const viteDistNested = path.resolve('dist/client/client/observer.html');
    if (fs.existsSync(viteDistTop)) return res.sendFile(viteDistTop);
    if (fs.existsSync(viteDistNested)) return res.sendFile(viteDistNested);
    res.status(500).send('Observer React bundle not found. Please run: npm run build:client');
  };

  // Executive Read-Only Spectator / Observer Room
  router.get('/observer/:id', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);

    // 1. Direct Access for Authenticated Corporate Buyer (Owner)
    const customerCredential = cookies['nta_customer_session'] ||
      (req.headers.authorization?.startsWith('Bearer ')
        ? validateSession(db, req.headers.authorization.slice(7), 'customer')?.sessionId : undefined);
    const custSession = validateSession(db, customerCredential, 'customer');
    if (custSession && custSession.role === 'customer' && custSession.organizationId) {
      const auction = db.prepare('SELECT customer_org_id FROM auctions WHERE id = ?').get(req.params.id) as any;
      if (auction && auction.customer_org_id === custSession.organizationId && hasCompanyFee(db,custSession.organizationId)) {
        return sendObserverBundle(req, res);
      }
    }

    // 2. Direct Access for Authenticated Admin / Operations Desk
    const adminSession = validateSession(db, cookies['nta_admin_session']);
    if (adminSession && adminSession.role === 'admin') {
      return sendObserverBundle(req, res);
    }

    // 3. Fallback for External Tokenized Spectator Links (?key=token_...)
    const token = req.query.key as string;
    if (typeof token === 'string' && token && !customerCredential && !cookies[registrationCookie] &&
        mayUseOperationalInvitations(db,req.params.id)) {
      try {
        const invite = db
          .prepare('SELECT role, is_revoked, expires_at FROM auction_invites WHERE token = ? AND auction_id = ?')
          .get(token, req.params.id) as any;
        const expiresAt = invite?.expires_at ? parseUtcTimestamp(invite.expires_at).getTime() : NaN;
        const isExpired = !Number.isFinite(expiresAt) || expiresAt <= Date.now();
        if (invite && invite.role === 'customer_observer' && !invite.is_revoked && !isExpired) {
          return sendObserverBundle(req, res);
        }
      } catch (e) {
        // Fallback
      }
    }

    // If neither authenticated nor presenting a valid token:
    res.status(403).send(`
      <!DOCTYPE html>
      <html lang="en">
      <head><meta charset="UTF-8"><title>Observer Access Denied - NexTrade</title><link rel="stylesheet" href="/assets/portal.css" /></head>
      <body class="bg-app text-ink min-h-screen flex items-center justify-center p-4">
        <div class="max-w-md w-full bg-surface p-8 rounded-2xl border border-slate-300 text-center space-y-4">
          <div class="text-red-400 text-4xl">🔒</div>
          <h1 class="text-xl font-bold">Unauthorized Spectator Session</h1>
          <p class="text-xs text-slate-600">Please sign in to your corporate buyer workspace or click the official invitation link to access this auction room.</p>
          <a href="/customer/login" class="inline-block bg-blue-600 hover:bg-blue-500 text-white font-bold px-5 py-2.5 rounded-lg text-xs">Customer Login</a>
        </div>
      </body>
      </html>
    `);
  });

  // ==========================================
  // REALM 3: SUPPLIER / VENDOR PLATFORM & BIDDING ROOM
  // ==========================================
  const sendVendorBundle = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    const viteDistTop = path.resolve('dist/client/vendor.html');
    const viteDistNested = path.resolve('dist/client/client/vendor.html');
    if (fs.existsSync(viteDistTop)) return res.sendFile(viteDistTop);
    if (fs.existsSync(viteDistNested)) return res.sendFile(viteDistNested);
    res.status(500).send('Vendor React bundle not found. Please run: npm run build:client');
  };

  // Vendor Portal Public Views (Login, Onboarding KYC, PIN Setup)
  router.get('/vendor/login', (req, res) => {
    const next = vendorReturnPath(req.query.next);
    const cookies = parseCookies(req.headers.cookie);
    const session = validateSession(db,cookies['nta_vendor_session'],'vendor');
    const returnPath = session ? undefined : next;
    res.setHeader('Set-Cookie', sessionCookie('nta_vendor_next', returnPath ? encodeURIComponent(returnPath) : '', returnPath ? 10/1440 : 0));
    if (session) {
      return res.redirect(next ?? '/vendor/dashboard');
    }
    return sendVendorBundle(req, res);
  });

  router.get(['/vendor/register', '/vendor/onboard', '/vendor/setup-pin'], (req, res) => {
    return sendVendorBundle(req, res);
  });

  const vendorAuth = requireVendorAuth(db);
  router.get('/vendor', vendorAuth, (_req, res) => res.redirect('/vendor/dashboard'));
  router.get('/vendor/dashboard', vendorAuth, sendVendorBundle);
  router.get('/vendor/help', vendorAuth, sendVendorBundle);
  router.get('/vendor/account',vendorAuth,(req,res)=>{
    res.set('X-Robots-Tag','noindex, nofollow');
    sendVendorBundle(req,res);
  });
  router.get(['/vendor/forgot-pin','/vendor/reset-pin','/vendor/verify-recovery-email'],(req,res)=>{
    res.set('X-Robots-Tag','noindex, nofollow');
    sendVendorBundle(req,res);
  });

  // Vendor Live Room Handler (supports both Tokenized URL & In-Session Cookie)
  const vendorAuctionUnavailable = (res: Response) => res.status(403).send(`
    <!DOCTYPE html>
    <html lang="en">
    <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Auction unavailable | NexTrade Auctions</title><link rel="stylesheet" href="/assets/portal.css"></head>
    <body class="bg-app text-ink min-h-screen flex items-center justify-center p-4">
      <main class="w-full max-w-md rounded-xl border border-slate-300 bg-surface p-6">
        <p class="text-sm font-semibold text-blue-700">NexTrade Auctions · Supplier Portal</p>
        <h1 class="my-3 text-xl font-bold">Auction unavailable</h1>
        <p class="text-sm text-slate-600">This link is unavailable for your account. Check your assigned auctions in the Supplier Hub.</p>
        <a href="/vendor/dashboard" class="mt-5 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">Return to Supplier Hub</a>
      </main>
    </body></html>`);

  const handleVendorBiddingAccess = (req: Request, res: Response) => {
    const auctionPath = vendorReturnPath('/live-auction/'+encodeURIComponent(String(req.params.id)));
    const vendorSession = validateSession(db,parseCookies(req.headers.cookie)['nta_vendor_session'],'vendor');
    if (!auctionPath || (req.query.key !== undefined &&
      (typeof req.query.key !== 'string' || !vendorReturnPath(auctionPath+'?key='+req.query.key)))) return vendorAuctionUnavailable(res);
    if (db.prepare(`SELECT 1 FROM billing_cancellations c JOIN auctions a ON a.id=c.auction_id
      WHERE a.status='cancelled' AND a.id=?`).get(req.params.id)) {
      if (!vendorSession?.organizationId||!db.prepare('SELECT 1 FROM billing_cancellation_vendors WHERE auction_id=? AND vendor_id=?')
        .get(req.params.id,vendorSession.organizationId)) return vendorAuctionUnavailable(res);
      const id=encodeURIComponent(String(req.params.id));
      return res.set('Cache-Control','no-store').type('html').send(`<!doctype html><html lang="en"><head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
        <meta name="referrer" content="no-referrer"><title>Auction cancelled | NexTrade</title>
        <link rel="stylesheet" href="/assets/portal.css"></head>
        <body class="bg-app text-ink min-h-screen flex items-center justify-center p-4"><main class="rounded-xl border border-slate-300 bg-surface p-8 space-y-4">
        <h1 class="text-2xl font-bold">Auction cancelled</h1><p>Bidding is closed.</p>
        <p><a class="underline" href="/api/vendor/reports/${id}" download>Download Cancellation Notice (PDF)</a></p>
        <p><a class="underline" href="/vendor/dashboard">Back to Supplier Hub</a></p></main></body></html>`);
    }
    if (!mayUseOperationalInvitations(db,String(req.params.id))) return vendorAuctionUnavailable(res);
    const token = req.query.key as string | undefined;
    const signIn = (destination: string) => res.redirect('/vendor/login?next='+encodeURIComponent(destination));

    // If no token in query, check if user has active vendor session cookie
    if (!token) {
      if (!vendorSession) return signIn(auctionPath);
      if (vendorSession && vendorSession.organizationId) {
        const invite = db
          .prepare(`SELECT token FROM auction_invites WHERE auction_id = ? AND vendor_id = ? AND is_revoked = 0
            AND datetime(expires_at) > datetime('now') ORDER BY datetime(expires_at) DESC LIMIT 1`)
          .get(req.params.id, vendorSession.organizationId) as any;
        if (invite) {
          return res.redirect(auctionPath+'?key='+encodeURIComponent(invite.token));
        }
      }

      return vendorAuctionUnavailable(res);
    }

    try {
      if (vendorSession?.organizationId) {
        const old = db.prepare("SELECT vendor_id FROM auction_invites WHERE token = ? AND auction_id = ? AND role = 'vendor'")
          .get(token, req.params.id) as any;
        if (old?.vendor_id === vendorSession.organizationId) {
          const fresh = db.prepare(`SELECT token FROM auction_invites WHERE auction_id = ? AND vendor_id = ?
            AND role = 'vendor' AND is_revoked = 0 AND datetime(expires_at) > datetime('now')
            ORDER BY datetime(expires_at) DESC LIMIT 1`).get(req.params.id, vendorSession.organizationId) as any;
          if (fresh && fresh.token !== token) return res.redirect(`/live-auction/${encodeURIComponent(String(req.params.id))}?key=${encodeURIComponent(fresh.token)}`);
        }
      }
      const invite = db
        .prepare('SELECT role, is_revoked, expires_at, vendor_id FROM auction_invites WHERE token = ? AND auction_id = ?')
        .get(token, req.params.id) as any;

      const expiresAt = invite?.expires_at ? parseUtcTimestamp(invite.expires_at).getTime() : NaN;
        const isExpired = !Number.isFinite(expiresAt) || expiresAt <= Date.now();

      if (!invite || invite.is_revoked || isExpired) {
        return vendorAuctionUnavailable(res);
      }

      if (invite.role === 'customer_observer') {
        return res.redirect(`/observer/${req.params.id}?key=${encodeURIComponent(token)}`);
      }

      // Valid supplier token -> Enforce supplier verification status before granting access or session cookie
      if (invite.vendor_id) {
        if (vendorSession && vendorSession.organizationId !== invite.vendor_id) return vendorAuctionUnavailable(res);
        const vnd = db.prepare('SELECT * FROM vendors WHERE id = ?').get(invite.vendor_id) as any;

        if (!vnd || vnd.status === 'blacklisted' || vnd.approval_revoked) {
          return res.status(403).send(`
            <!DOCTYPE html>
            <html lang="en">
            <head><meta charset="UTF-8"><title>Account Suspended - NexTrade</title><link rel="stylesheet" href="/assets/portal.css" /></head>
            <body class="bg-app text-ink min-h-screen flex items-center justify-center p-4">
              <div class="max-w-md w-full bg-surface p-8 rounded-2xl border border-slate-300 text-center space-y-4 shadow-xl">
                <div class="text-red-400 text-4xl">⛔</div>
                <h1 class="text-xl font-bold">Supplier Account Restricted</h1>
                <p class="text-xs text-slate-600">Your supplier account is suspended or unrecognized. Please contact the NexTrade compliance desk.</p>
              </div>
            </body>
            </html>
          `);
        }

        if (vnd.status === 'pending_approval') {
          return res.status(403).send(`
            <!DOCTYPE html>
            <html lang="en">
            <head><meta charset="UTF-8"><title>KYC Under Review - NexTrade</title><link rel="stylesheet" href="/assets/portal.css" /></head>
            <body class="bg-app text-ink min-h-screen flex items-center justify-center p-4">
              <div class="max-w-md w-full bg-surface p-8 rounded-2xl border border-slate-300 text-center space-y-4 shadow-xl">
                <div class="text-amber-400 text-4xl">⏳</div>
                <h1 class="text-xl font-bold">KYC Verification In Progress</h1>
                <p class="text-xs text-slate-600">Your supplier compliance profile is currently under review by NexTrade Operations Desk.</p>
              </div>
            </body>
            </html>
          `);
        }

        if (vnd.status === 'unregistered') {
          return res.redirect(`/vendor/onboard?token=${encodeURIComponent(token)}`);
        }

        if (vnd.status === 'approved' && !vnd.password_hash) {
          const type = resolveOnboardingType(vnd);
          return res.redirect(`/vendor/${type === 'full' ? 'onboard' : 'setup-pin'}?token=${encodeURIComponent(token)}`);
        }

        // The invitation establishes auction eligibility, not employee identity.
        // Preserve the link and PIN login workflow; never mint a vendor session from a URL alone.
        if (!vendorSession) return signIn(auctionPath+'?key='+encodeURIComponent(token));
      }

      // Valid supplier token -> serve compiled React vendor bundle
      return sendVendorBundle(req, res);
    } catch (e) {
      return res.status(500).send('Unable to verify auction invitation.');
    }
  };

  router.get('/live-auction/:id', handleVendorBiddingAccess);
  router.get('/auction/:id', handleVendorBiddingAccess);

  // Unified Home Gateway Landing Page
  router.get(['/terms','/terms/customer','/terms/vendor','/terms/archive','/privacy','/privacy/archive'], sendLandingBundle);
  router.get('/legal/archive/:version', (req,res)=>{
    if (!findLegalDocument(req.params.version)) return res.status(404).send('Document version not found.');
    return sendLandingBundle(req,res);
  });
  router.get('/', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies['nta_admin_session'] && validateSession(db, cookies['nta_admin_session'], 'admin')) {
      return res.redirect('/admin/auctions');
    }
    if (cookies['nta_customer_session'] && validateSession(db, cookies['nta_customer_session'], 'customer')) {
      return res.redirect('/customer/dashboard');
    }
    if (cookies['nta_vendor_session'] && validateSession(db, cookies['nta_vendor_session'], 'vendor')) {
      return res.redirect('/vendor/dashboard');
    }
    return sendLandingBundle(req, res);
  });

  const resolveRoomViewer = (
    req: Request,
    auction: any
  ): { viewerRole: 'admin' | 'observer' | 'vendor' | null; viewerVendorId?: string } => {
    const cookies = parseCookies(req.headers.cookie);
    const adminSession = validateSession(db, cookies['nta_admin_session'], 'admin');
    const customerCookie = cookies['nta_customer_session'];
    const customerSession = validateSession(db, customerCookie ||
      (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : undefined), 'customer');
    const vendorSession = validateSession(db, cookies['nta_vendor_session'], 'vendor');
    const keyToken = String(req.query.key || '').trim();

    if (adminSession?.role === 'admin') {
      return { viewerRole: 'admin' };
    }
    if (customerSession?.role === 'customer' && customerSession.organizationId === auction.customer_org_id &&
      hasCompanyFee(db,customerSession.organizationId)) {
      return { viewerRole: 'observer' };
    }
    if (!mayUseOperationalInvitations(db,auction.id)) return {viewerRole:null};
    if (vendorSession?.role === 'vendor' && vendorSession.organizationId) {
      const supplied = keyToken ? db.prepare("SELECT vendor_id FROM auction_invites WHERE token = ? AND auction_id = ? AND role = 'vendor'")
        .get(keyToken, req.params.id) as any : null;
      if (!keyToken || supplied?.vendor_id === vendorSession.organizationId) {
        const active = db.prepare(`SELECT id FROM auction_invites WHERE auction_id = ? AND vendor_id = ?
          AND role = 'vendor' AND is_revoked = 0 AND datetime(expires_at) > datetime('now') LIMIT 1`)
          .get(req.params.id, vendorSession.organizationId);
        const approved = db.prepare('SELECT status, password_hash FROM vendors WHERE id = ?')
          .get(vendorSession.organizationId) as any;
        if (active && approved?.status === 'approved' && approved.password_hash)
          return { viewerRole: 'vendor', viewerVendorId: vendorSession.organizationId };
      }
    }
    if (keyToken) {
      const invite = db
        .prepare('SELECT role, is_revoked, expires_at, vendor_id FROM auction_invites WHERE token = ? AND auction_id = ?')
        .get(keyToken, req.params.id) as any;
      const expiresAt = invite?.expires_at ? parseUtcTimestamp(invite.expires_at).getTime() : NaN;
        const isExpired = !Number.isFinite(expiresAt) || expiresAt <= Date.now();
      if (invite && !invite.is_revoked && !isExpired) {
        if (invite.role === 'customer_observer' && !customerCookie && !customerSession && !cookies[registrationCookie]) {
          return { viewerRole: 'observer' };
        }
        if (invite.role === 'vendor' && invite.vendor_id &&
            vendorSession?.organizationId === invite.vendor_id) {
          const vnd = db.prepare('SELECT status, password_hash FROM vendors WHERE id = ?').get(invite.vendor_id) as any;
          if (vnd?.status === 'approved' && vnd.password_hash) {
            return { viewerRole: 'vendor', viewerVendorId: invite.vendor_id };
          }
        }
      }
      return { viewerRole: null };
    }
    if (vendorSession?.role === 'vendor' && vendorSession.organizationId) {
      const invite = db
        .prepare('SELECT is_revoked, expires_at FROM auction_invites WHERE auction_id = ? AND vendor_id = ? AND is_revoked = 0')
        .get(req.params.id, vendorSession.organizationId) as any;
      const expiresAt = invite?.expires_at ? parseUtcTimestamp(invite.expires_at).getTime() : NaN;
        const isExpired = !Number.isFinite(expiresAt) || expiresAt <= Date.now();
      const vnd = db.prepare('SELECT status FROM vendors WHERE id = ?').get(vendorSession.organizationId) as any;
      if (invite && !isExpired && vnd?.status === 'approved') {
        return { viewerRole: 'vendor', viewerVendorId: vendorSession.organizationId };
      }
    }
    return { viewerRole: null };
  };

  // Live bidding room state & audit log (Strict Role-Scoped Confidentiality)
  router.get('/api/auctions/:id/room-state', (req, res) => {
    const auction = db
      .prepare(`
        SELECT a.*, o.name as customer_name, o.gstin as customer_gstin 
        FROM auctions a 
        LEFT JOIN organizations o ON a.customer_org_id = o.id 
        WHERE a.id = ?
      `)
      .get(req.params.id) as any;

    if (!auction) return res.status(404).json({ error: 'Auction not found' });

    const { viewerRole, viewerVendorId } = resolveRoomViewer(req, auction);

    if (!viewerRole) {
      return res.status(401).json({
        error: 'Unauthorized: Valid session or active invitation key required to access auction room state.',
      });
    }

    // Dynamic timer check: Atomically close auction & all lots if duration elapsed
    if (auction.status === 'live' || auction.status === 'extended') {
      const now = new Date();
      const endTime = parseUtcTimestamp(auction.current_end);
      if (now >= endTime) {
        closeExpiredAuction(db, auction.id);
        auction.status = 'ended';
      }
    }

    const {responsible_user_id,responsibility_version,created_by_user_id,...roomAuction}=auction;
    const rawLots = repo.getLotsForAuction(req.params.id);

    if (viewerRole === 'vendor') {
      const lots = sanitizeLotsForVendor(rawLots, viewerVendorId);
      const selfBids = db
        .prepare(`
          SELECT b.id, b.lot_id, b.vendor_id, b.amount, b.created_at, l.product_name, l.uom
          FROM bids b
          JOIN lots l ON b.lot_id = l.id
          WHERE l.auction_id = ? AND b.vendor_id = ?
          ORDER BY b.created_at DESC
          LIMIT 50
        `)
        .all(req.params.id, viewerVendorId);

      return res.json({ auction:roomAuction, lots, bids: selfBids });
    }

    const bids = db
      .prepare(`
        SELECT b.*, v.company_name as vendor_name, l.product_name, l.uom, l.reserve_price
        FROM bids b 
        JOIN lots l ON b.lot_id = l.id 
        JOIN vendors v ON b.vendor_id = v.id 
        WHERE l.auction_id = ? 
        ORDER BY b.created_at DESC 
        LIMIT 100
      `)
      .all(req.params.id);

    res.json({ auction:roomAuction, lots: rawLots, bids });
  });

  // Authorized Settlement Audit PDF Download for Admin & Observer Rooms
  router.get('/api/auctions/:id/settlement-pdf', async (req, res) => {
    try {
      const auction = db
        .prepare(`
          SELECT a.*, o.name as company_name, o.gstin
          FROM auctions a
          LEFT JOIN organizations o ON a.customer_org_id = o.id
          WHERE a.id = ?
        `)
        .get(req.params.id) as any;

      if (!auction) return res.status(404).json({ error: 'Auction not found.' });

      const { viewerRole } = resolveRoomViewer(req, auction);
      if (!viewerRole) {
        return res.status(401).json({
          error: 'Unauthorized: Valid session or observer invitation key required.',
        });
      }
      if (viewerRole === 'vendor') {
        return res.status(403).json({
          error: 'Forbidden: Suppliers cannot download internal buyer settlement reports.',
        });
      }

      if (auction.status === 'live' || auction.status === 'extended') {
        const now = new Date();
        const endTime = parseUtcTimestamp(auction.current_end);
        if (now >= endTime) {
          closeExpiredAuction(db, auction.id);
          auction.status = 'ended';
        }
      }

      if (auction.status !== 'ended') {
        return res.status(400).json({
          error: 'Settlement PDF report is only available after the auction has concluded.',
        });
      }

      const pdfPath = await generateAuctionSettlementPdfFromDb(db, auction);
      return res.download(pdfPath, `Settlement-Report-${auction.id}.pdf`);
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Unable to generate settlement report.' });
    }
  });

  return router;
}
