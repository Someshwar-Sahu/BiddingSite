import {registerReportRoutes} from './admin-reports.js';
import {logOperation} from '../operations-log.js';
import {finishVisits} from '../participation.js';
function setVisibility(db:Database.Database,id:string,mode:unknown){
  if(mode===undefined) return;
  if(mode!=='price_rank' && mode!=='rank_only') throw Error('Choose Price and Rank or Rank Only.');
  db.prepare('UPDATE auctions SET bid_visibility=? WHERE id=?').run(mode,id);
}
import {recordSchedule,invited,hasBids,publishEdit,supplierUpdate} from '../schedule-changes.js';
import {accessControls,accessSummary} from '../access-monitor.js';
import { allocateAuctionReference } from '../auction-reference.js';
import { recordAssignment,requireEligibleAssignee,responsibleRecipient } from '../responsibility.js';
import { tenderSchedule } from '../tender-specifications.js';
import {enabledType, compatibleLots, neutralLots} from '../auction-lifecycle.js';
import { auctionNumber, validLotsFor, isTerminalAuction, optionalTextUpdate } from '../auction-validation.js';
import {emitScopedAuctionStatus} from '../sockets/auction-events.js';
import { Router } from 'express';
import Database from 'better-sqlite3';
import { AuctionRepository, parseUtcTimestamp, closeExpiredAuction } from '../auction-repository.js';
import { generateMagicToken, buildAccessUrl, buildWhatsAppShareUrl } from '../magic-link.js';
import {downloadSettlement,reviseSettlements} from '../settlement-reports.js';
import {createHash} from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
import { persistNotification,publishNotification } from '../notifications.js';
import {
  sendSupplierOnboardingInviteEmail,
  sendKycApprovalEmail,
  sendAuctionInvitationEmail,
} from '../email-service.js';
import {
  upsertAndLinkVendor,
  dispatchVendorOnboardingEmails,
  appendTokenHistory,
  resolveOnboardingType,
  hasVerifiedLegalDetails,
  isPlaceholderVendorEmail,
  buildVendorOnboardingUrl,
  type PendingOnboardingInvite,
} from '../vendor-onboarding.js';

import { issueAuctionInvitation, refreshActiveInvitations } from '../auction-invitations.js';
export { auctionInviteExpiry } from '../auction-invitations.js';

/**
 * Robust helper to process assigned and custom vendors during auction creation and updates.
 * Guarantees that less input or partial fields never violate DB constraints,
 * always adds/updates vendors via the unified onboarding pipeline,
 * links them to the corporate client in `company_vendors`,
 * and issues active Magic Link tokens in `auction_invites`.
 */
export class SupplierEligibilityError extends Error {}
export class SupplierSuspendedError extends SupplierEligibilityError {}

export function processAuctionVendors(
  db: Database.Database,
  auctionId: string,
  customerOrgId: string,
  customerVendors: any[],
  processedVendorIdsOut?: Set<string>
): PendingOnboardingInvite[] {
  const pendingInvites: PendingOnboardingInvite[] = [];
  if (!Array.isArray(customerVendors)) return pendingInvites;


  for (const cv of customerVendors) {
    if (!cv || (cv.role && cv.role !== 'vendor')) continue;

    const rawCompany = typeof cv.company_name === 'string' ? cv.company_name.trim() : '';
    const rawEmail = typeof cv.email === 'string' ? cv.email.trim().toLowerCase() : '';
    const rawPhone = typeof cv.phone === 'string' ? cv.phone.trim() : '';
    const rawContact = typeof cv.contact_person === 'string' ? cv.contact_person.trim() : '';
    const rawGstin = typeof cv.gstin === 'string' ? cv.gstin.trim() : null;
    const rawPan = typeof cv.pan === 'string' ? cv.pan.trim() : null;

    if (!rawCompany && !rawEmail && !rawPhone) {
      continue;
    }

    let email = rawEmail;
    if (!email) {
      const cleanPhone = rawPhone.replace(/[^0-9]/g, '');
      const cleanName = rawCompany.toLowerCase().replace(/[^a-z0-9]/g, '_');
      if (cleanPhone) {
        email = `vendor_${cleanPhone}@vendor.nextradeauctions.com`;
      } else if (cleanName) {
        email = `${cleanName}@vendor.nextradeauctions.com`;
      } else {
        email = `vendor_${Date.now()}_${Math.random().toString(36).substring(2, 6)}@vendor.nextradeauctions.com`;
      }
    }

    const companyName = rawCompany || email.split('@')[0].toUpperCase();
    const vendorId = cv.vendor_id || cv.id;
    if (vendorId) {
      const candidate = db.prepare(`SELECT v.status,
        EXISTS(SELECT 1 FROM company_vendors WHERE company_id = ? AND vendor_id = v.id) AS in_pool,
        EXISTS(SELECT 1 FROM auction_invites WHERE auction_id = ? AND vendor_id = v.id AND role = 'vendor' AND is_revoked = 0) AS assigned
        FROM vendors v WHERE v.id = ?`).get(customerOrgId, auctionId, vendorId) as {status:string;in_pool:number;assigned:number} | undefined;
      if (!candidate || (!candidate.in_pool && !candidate.assigned && candidate.status !== 'approved')) {
        throw new SupplierEligibilityError('Select a supplier from this company’s pool or the approved supplier directory.');
      }
    }
    const { vendor, pendingInvite } = upsertAndLinkVendor(db, {
      vendorId,
      companyId: customerOrgId,
      company_name: companyName,
      contact_person: rawContact || 'Representative',
      email,
      phone: rawPhone || 'N/A',
      gstin: rawGstin,
      pan: rawPan,
    });

    // Preserve existing invitations when editing unrelated fields, but never
    // issue a new active invitation to a suspended supplier.
    if (vendor.status === 'blacklisted' || vendor.approval_revoked) {
      const existingActive = db.prepare("SELECT 1 FROM auction_invites WHERE auction_id=? AND vendor_id=? AND role='vendor' AND is_revoked=0").get(auctionId, vendor.id);
      if (!existingActive) throw new SupplierSuspendedError('Supplier approval is suspended; explicit admin approval is required.');
      processedVendorIdsOut?.add(vendor.id);
      continue;
    }
    if (processedVendorIdsOut?.has(vendor.id)) continue;
    processedVendorIdsOut?.add(vendor.id);

    if (pendingInvite) {
      pendingInvites.push(pendingInvite);
    }

    issueAuctionInvitation(db, auctionId, 'vendor', vendor.id);
  }

  return pendingInvites;
}

export function createAdminAuctionsRouter(db: Database.Database, repo: AuctionRepository, io?: SocketIOServer): Router {
  const router = Router();
  registerReportRoutes(router,db,io);
  accessControls(router,db);

  // 1. Overview
  router.get('/overview', (_req, res) => {
    const auctions = db.prepare(`
      SELECT a.*, o.name as customer_name,
        r.source_id,r.kind AS repeat_kind,
        (a.status IN ('ended','cancelled') AND (
          EXISTS(SELECT 1 FROM missed_closures WHERE auction_id=a.id) OR
          EXISTS(SELECT 1 FROM access_interruptions WHERE julianday(started)<=julianday(a.current_end)
            AND (recovered IS NULL OR julianday(recovered)>=julianday(a.current_end)))
        )) AS review_interruption,
        (SELECT COUNT(*) FROM lots WHERE auction_id = a.id) as lot_count
      FROM auctions a
      LEFT JOIN organizations o ON a.customer_org_id = o.id
      LEFT JOIN auction_repeats r ON r.auction_id=a.id
      ORDER BY a.created_at DESC
    `).all();

    const vendors = db.prepare(`
      SELECT v.*,
        (SELECT GROUP_CONCAT(o.name, ', ') 
         FROM company_vendors cv 
         JOIN organizations o ON cv.company_id = o.id 
         WHERE cv.vendor_id = v.id) as assigned_companies,
        (SELECT GROUP_CONCAT(cv.company_id, ',') 
         FROM company_vendors cv 
         WHERE cv.vendor_id = v.id) as assigned_company_ids
      FROM vendors v 
      ORDER BY v.created_at DESC
    `).all();

    const invites = db.prepare(`
      SELECT i.*, v.company_name, v.phone, v.email
      FROM auction_invites i
      LEFT JOIN vendors v ON i.vendor_id = v.id
      ORDER BY i.created_at DESC
    `).all() as any[];

    const baseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
    const enrichedInvites = invites.map((inv) => {
      const accessUrl = buildAccessUrl(baseUrl, inv.auction_id, inv.token, inv.role);
      const waUrl = inv.phone
        ? buildWhatsAppShareUrl(inv.phone, inv.company_name || 'Partner', inv.auction_id, accessUrl)
        : null;
      return { ...inv, accessUrl, waUrl };
    });

    // Internal password hashes never belong in a browser API response.
    const safeVendors = (vendors as any[]).map(({ password_hash, ...vendor }) => vendor);
    res.json({ access:accessSummary(db), auctions, vendors: safeVendors, invites: enrichedInvites });
  });

  // Controlled admin operation; atomic status transition with auditable reason.
  router.post('/auctions/:id/control', (req, res) => {
    const action = String(req.body?.action || '');
    const reason = String(req.body?.reason || '').trim();
    const minutes = auctionNumber(req.body?.minutes);
    if (!['end', 'extend', 'cancel'].includes(action) || reason.length < 8 || reason.length > 1000) {
      return res.status(400).json({error: 'Choose End, Extend or Cancel and provide a reason (8–1000 characters).'});
    }
    if (action === 'extend' && (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 120)) {
      return res.status(400).json({error: 'Extension must be between 1 and 120 minutes.'});
    }
    try {
      const actor = (req as any).adminUser;
      const result = db.transaction(() => {
        const auction = db.prepare('SELECT * FROM auctions WHERE id = ?').get(req.params.id) as any;
        if (!auction) return {error: 'Auction not found.', status: 404};
        if (['live','extended'].includes(auction.status) && parseUtcTimestamp(auction.current_end).getTime() <= Date.now()) {
          closeExpiredAuction(db, auction.id, io);
          return {error:'Auction has already expired.', status:409};
        }
        if (action === 'cancel' && !['scheduled', 'live', 'extended'].includes(auction.status))
          return {error: 'This auction can no longer be cancelled.', status: 409};
        if (action !== 'cancel' && !['live', 'extended'].includes(auction.status))
          return {error: 'Only a live auction can be ended or extended.', status: 409};
        let newStatus = auction.status;
        let end = auction.current_end;
        if (action === 'end') {newStatus = 'ended'; end = new Date().toISOString();}
        if (action === 'cancel') {newStatus = 'cancelled'; end = new Date().toISOString();}
        if (action === 'extend') {newStatus = 'extended'; end = new Date(Math.max(Date.now(), parseUtcTimestamp(end).getTime()) + minutes * 60_000).toISOString();}
        const extraBuffer = action === 'extend'
          ? Math.max(auction.max_buffer_minutes, Math.ceil((parseUtcTimestamp(end).getTime() - parseUtcTimestamp(auction.scheduled_end).getTime()) / 60000))
          : auction.max_buffer_minutes;
        db.prepare('UPDATE auctions SET status = ?, current_end = ?, max_buffer_minutes = ? WHERE id = ?')
          .run(newStatus, end, extraBuffer, auction.id);
        if (action === 'extend') refreshActiveInvitations(db, auction.id);
        else finishVisits(db,auction.id,Date.now());
        if (action !== 'extend') db.prepare("UPDATE lots SET status = 'closed' WHERE auction_id = ?").run(auction.id);
        db.prepare(`INSERT INTO auction_admin_actions (auction_id, admin_user_id, action, reason, previous_status, new_status, minutes)
          VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .run(auction.id, actor?.userId || 'admin', action, reason, auction.status, newStatus, action === 'extend' ? minutes : null);
        const notification=auction.customer_org_id?persistNotification(db,{
          recipient_role:'customer',...responsibleRecipient(db,auction.customer_org_id,'auction',auction.id),
          title:`${auction.auction_type==='forward'?'Sale':'Purchase'} auction ${action==='end'?'closed early':action==='extend'?'extended':'cancelled'}: ${auction.id}`,
          message:action==='cancel'?'Bidding has been cancelled. No award was made.':action==='end'?'Bidding has closed. Review the final bids.':'The auction deadline has been extended.',type:'auction_concluded',reference_id:auction.id,target_url:`/customer/auctions/${encodeURIComponent(auction.id)}`,
        }):null;
        if(action==='cancel') supplierUpdate(db,auction.id,'cancelled');
        return {auctionId:auction.id,customerOrgId:auction.customer_org_id,status:newStatus,currentEnd:end,notification};
      }).immediate();
      if ('error' in result) return res.status(result.status).json({error: result.error});
      logOperation({event:'auction',auctionId:result.auctionId,status:action==='end'?'ended':action==='cancel'?'cancelled':'extended'});
      if (io) {
        emitScopedAuctionStatus(io, db, result.auctionId, result.customerOrgId, result.status);
        if (action === 'end') io.to(`auction:${result.auctionId}`).emit('auction_ended', {auctionId: result.auctionId});
        if (action === 'cancel') io.to(`auction:${result.auctionId}`).emit('auction_cancelled', {auctionId: result.auctionId});
        if (action === 'extend') io.to(`auction:${result.auctionId}`).emit('auction_extended', {
          newEndTime: result.currentEnd, manual: true, remainingMs:Math.max(0,parseUtcTimestamp(result.currentEnd).getTime()-Date.now())
        });
      }
      const {notification,...outcome}=result;
      publishNotification(io??null,notification);
      res.json({success:true,...outcome});
    } catch (err: any) {res.status(500).json({error: 'Unable to complete auction management action.'});}
  });

  router.get('/auctions/:id/actions', (req, res) => {
    const actions = db.prepare('SELECT * FROM auction_admin_actions WHERE auction_id = ? ORDER BY id DESC')
      .all(req.params.id);
    res.json({actions});
  });

  // 2. Next sequential Auction ID
  // 3. Single Auction details (for editing)
  router.get('/auctions/:id', (req, res) => {
    const auction = db.prepare('SELECT * FROM auctions WHERE id = ?').get(req.params.id) as any;
    if (!auction) return res.status(404).json({ error: 'Auction not found' });

    const lots = auction.auction_type === 'forward'
      ? db.prepare('SELECT * FROM editor_lots WHERE auction_id=? ORDER BY lot_number').all(req.params.id)
      : repo.getLotsForAuction(req.params.id);
    const assignedVendors = db.prepare(`
      SELECT i.id as invite_id, i.token, i.role, v.id as vendor_id, v.company_name, v.contact_person, v.email, v.phone, v.gstin, v.status as vendor_status,v.approval_revoked, (coalesce(v.password_hash,'')<>'') AS pin_ready
      FROM auction_invites i
      LEFT JOIN vendors v ON i.vendor_id = v.id
      WHERE i.auction_id = ? AND i.role = 'vendor' AND i.is_revoked = 0 AND v.id IS NOT NULL
        AND i.id = (SELECT i2.id FROM auction_invites i2 WHERE i2.auction_id = i.auction_id AND i2.vendor_id = i.vendor_id AND i2.role = 'vendor' AND i2.is_revoked = 0 ORDER BY i2.created_at DESC, i2.id DESC LIMIT 1)
    `).all(req.params.id);

    const history=db.prepare('SELECT * FROM schedule_history WHERE auction_id=? ORDER BY id DESC').all(req.params.id);
    res.json({ auction, lots, assignedVendors, history });
  });

  // 4. Create Auction with lots & assigned vendors
  router.post('/auctions', (req, res) => {
    const {
      title,
      customer_org_id,
      responsible_user_id,
      scheduled_start,
      duration_minutes,
      anti_sniping_minutes,
      max_buffer_minutes,
      category,
      delivery_location,
      special_instructions,
      payment_terms,
      delivery_timeline,
      compliance_requirements,
      lots: submittedLots,
      customerVendors,
    } = req.body;

    if (!title || typeof customer_org_id !== 'string' || !customer_org_id) {
      return res.status(400).json({ error: 'Missing required auction fields (title, customer_org_id).' });
    }

    const duration = duration_minutes === undefined ? 60 : auctionNumber(duration_minutes);
    const start = tenderSchedule(scheduled_start, duration)?.start ?? new Date(NaN);
    if (!Number.isFinite(duration) || duration <= 0) return res.status(400).json({error:'Enter a positive auction duration.'});
    if (!(start.getTime()>Date.now())) return res.status(400).json({error:'Enter a future start time with a timezone offset.'});
    const type = req.body.auction_type;
    if (!enabledType(db,type)) return res.status(400).json({error:'Select an available auction type. Reload if necessary.'});
    const lots = compatibleLots(type,submittedLots);
    if (!validLotsFor(type,neutralLots(lots))) return res.status(400).json({error:'Check product names, quantities, bid steps and the starting price against the reserve for this auction type.'});
    const end = new Date(start.getTime() + duration * 60 * 1000);
    if (!Number.isFinite(end.getTime()) || end.getTime() <= Date.now()) return res.status(400).json({error:'Auction end must be in the future.'});
    const trigger = anti_sniping_minutes === undefined ? 2 : auctionNumber(anti_sniping_minutes);
    const buffer = max_buffer_minutes === undefined ? 30 : auctionNumber(max_buffer_minutes);
    if (!(trigger >= 0) || !(buffer >= 0)) return res.status(400).json({error:'Enter nonnegative anti-sniping trigger and hard stop buffer values.'});

    const transaction = db.transaction(() => {
      const repeat=req.body.repeat;
      const digest=repeat===undefined?'':createHash('sha256').update(JSON.stringify(req.body)).digest('hex');
      if(repeat!==undefined){
        if(!repeat || typeof repeat.source!=='string' || !['duplicate','reauction'].includes(repeat.kind) ||
           typeof repeat.key!=='string' || !/^[a-z0-9-]{32,64}$/i.test(repeat.key) || repeat.reviewed!==true)
          throw Error('Review the source, prices and supplier selection before publishing.');
        const prior=db.prepare('SELECT auction_id,body_hash FROM auction_repeats WHERE request_key=?').get(repeat.key) as {auction_id:string;body_hash:string}|undefined;
        if(prior){
          if(prior.body_hash!==digest) throw Error('This repeat was already published with different details.');
          return {id:prior.auction_id,pendingOnboarding:[],notification:null,createdInvites:[]};
        }
        const source=db.prepare('SELECT status FROM auctions WHERE id=? AND customer_org_id=? AND auction_type=?').pluck().get(repeat.source,customer_org_id,type);
        if(source!=='ended' && !(source==='cancelled' && repeat.kind==='reauction'))
          throw Error('Choose a concluded auction for this company, or a cancellation for re-auction.');
        for(const supplier of customerVendors??[]){
          const vid=supplier?.vendor_id||supplier?.id;
          if(vid&&!db.prepare("SELECT 1 FROM vendors WHERE id=? AND status='approved' AND approval_revoked=0 AND password_hash<>''").get(vid))
            throw Error('An existing supplier is no longer eligible. Review the supplier list.');
        }
      }
      if (typeof responsible_user_id!=='string' || !responsible_user_id) throw new Error('Select an employee responsible for this auction.');
      requireEligibleAssignee(db,customer_org_id,responsible_user_id);
      const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(customer_org_id) as {name: string} | undefined;
      if (!org) throw new Error('Corporate client organization not found.');
      const id = allocateAuctionReference(db, org.name);
      db.prepare(`
        INSERT INTO auctions (auction_type,
          id, title, customer_org_id, scheduled_start, scheduled_end, 
          duration_minutes, anti_sniping_minutes, extension_step_minutes, 
          max_buffer_minutes, current_end, status, category, delivery_location, 
          special_instructions, payment_terms, delivery_timeline, compliance_requirements,responsible_user_id,responsibility_version,created_by_user_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 3, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `).run(
        type, id,
        title,
        customer_org_id,
        start.toISOString(),
        end.toISOString(),
        duration,
        trigger,
        buffer,
        end.toISOString(),
        category || 'General Procurement',
        delivery_location || 'Corporate Site',
        special_instructions || 'Standard commercial settlement terms',
        payment_terms || null,
        delivery_timeline || null,
        compliance_requirements || null,responsible_user_id,(req as any).adminUser.userId
      );
      setVisibility(db,id,req.body.bid_visibility);
      if(repeat) db.prepare('INSERT INTO auction_repeats(auction_id,source_id,kind,request_key,body_hash) VALUES(?,?,?,?,?)')
        .run(id,repeat.source,repeat.kind,repeat.key,digest);
      recordAssignment(db,{organizationId:customer_org_id,kind:'auction',recordId:id,actorId:(req as any).adminUser.userId,
        employeeId:responsible_user_id,reason:'Admin assigned the responsible employee on creation.'},null,1);

      if (Array.isArray(lots)) {
        lots.forEach((lot: any, index: number) => {
          db.prepare(`
            INSERT INTO lots (id, auction_id, lot_number, product_name, category, quantity, uom, start_price, reserve_price, bid_step, specifications)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `lot_${id}_${index + 1}`,
            id,
            index + 1,
            lot.product_name,
            lot.category || 'Standard',
            lot.quantity,
            lot.uom || 'Units',
            lot.start_price,
            lot.reserve_price,
            lot.bid_decrement,
            String(lot.specifications || '').slice(0, 10000) || null
          );
        });
      }

      // Robust processing of customer vendors (custom or pool)
      const pendingOnboarding=processAuctionVendors(db,id,customer_org_id,customerVendors);
      if(start.getTime()<=Date.now()) throw Error('Select a future start time.');
      const notification=persistNotification(db,{recipient_role:'customer',...responsibleRecipient(db,customer_org_id,'auction',id),
        type:'auction_live',title:`${type==='forward'?'Sale':'Purchase'} auction assigned: ${id}`,message:'NexTrade Operations assigned you responsibility for this auction.',
        reference_id:id,target_url:`/customer/auctions/${encodeURIComponent(id)}`});
      const createdInvites = db.prepare(`
        SELECT ai.token, v.company_name, v.email
        FROM auction_invites ai
        JOIN vendors v ON ai.vendor_id = v.id
        WHERE ai.auction_id = ? AND ai.role = 'vendor' AND ai.is_revoked = 0
          AND v.status = 'approved' AND v.password_hash <> ''
      `).all(id) as {token:string;company_name:string;email:string|null}[];
      return {id,pendingOnboarding,notification,createdInvites};
    });

    let created: ReturnType<typeof transaction>;
    try {
      created=transaction.immediate();
    } catch (err: any) {
      return res.status(400).json({ error: err.message });
    }

    const {id,pendingOnboarding,notification,createdInvites}=created;
    res.json({ success: true, auctionId: id });
    publishNotification(io??null,notification);
    if (pendingOnboarding.length > 0) {
      dispatchVendorOnboardingEmails(pendingOnboarding).catch((err) =>
        console.error('Supplier onboarding mail failed on auction creation.')
      );
    }
    const baseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
    for (const inv of createdInvites) {
      if (!inv.email || isPlaceholderVendorEmail(inv.email)) continue;
      const accessUrl = buildAccessUrl(baseUrl, id, inv.token);
      sendAuctionInvitationEmail(inv.email, inv.company_name, id, title, start.toISOString(), accessUrl, type).catch((err) =>
        console.error('Supplier invitation mail failed.')
      );
    }
  });

  // 5. Update / Edit Auction
  router.put('/auctions/:id', (req, res) => {
    const auctionId = req.params.id;
    const {
      title,
      scheduled_start,
      duration_minutes,
      anti_sniping_minutes,
      max_buffer_minutes,
      category,
      delivery_location,
      special_instructions,
      payment_terms,
      delivery_timeline,
      compliance_requirements,
      lots: submittedLots,
      customerVendors,
      edit_version,
    } = req.body;

    const existing = db.prepare('SELECT * FROM auctions WHERE id = ?').get(auctionId) as any;
    if (existing && (!enabledType(db,existing.auction_type) || req.body.auction_type !== existing.auction_type))
      return res.status(409).json({error:'Auction type is locked.'});
    if (!existing) return res.status(404).json({ error: 'Auction not found.' });

    if (existing.status === 'live' || existing.status === 'extended') {
      return res.status(400).json({
        error: 'Cannot edit an auction while live bidding is active. Procurement lots, reserve ceilings, and rules are locked to protect bidding integrity.',
      });
    }

    if (isTerminalAuction(existing.status)) {
      return res.status(400).json({ error: 'Cannot edit an ended or cancelled auction.' });
    }

    if (db.prepare('SELECT 1 FROM bids b JOIN lots l ON b.lot_id = l.id WHERE l.auction_id = ? LIMIT 1').get(auctionId)) return res.status(409).json({error:'Auctions with bidding history cannot be edited.'});
    const duration = duration_minutes === undefined ? existing.duration_minutes : auctionNumber(duration_minutes);
    const start = scheduled_start === undefined ? parseUtcTimestamp(existing.scheduled_start) : tenderSchedule(scheduled_start, duration)?.start ?? new Date(NaN);
    if (!Number.isFinite(duration) || duration <= 0) return res.status(400).json({error:'Enter a positive auction duration.'});
    const moving=existing.reschedule_required || start.getTime()!==parseUtcTimestamp(existing.scheduled_start).getTime();
    if (!Number.isFinite(start.getTime()) || (moving && start.getTime()<=Date.now())) return res.status(400).json({error:'Choose a future start time in IST.'});
    const lots = submittedLots === undefined ? undefined : compatibleLots(existing.auction_type,submittedLots);
    if (lots !== undefined && !validLotsFor(existing.auction_type,neutralLots(lots))) return res.status(400).json({error:'Check product names, quantities, bid steps and the starting price against the reserve for this auction type.'});
    const end = new Date(start.getTime() + duration * 60 * 1000);
    if (!Number.isFinite(end.getTime()) || end.getTime() <= Date.now()) return res.status(400).json({error:'Auction end must be in the future.'});
    const trigger = anti_sniping_minutes === undefined ? existing.anti_sniping_minutes : auctionNumber(anti_sniping_minutes);
    const buffer = max_buffer_minutes === undefined ? existing.max_buffer_minutes : auctionNumber(max_buffer_minutes);
    if (!(trigger >= 0) || !(buffer >= 0)) return res.status(400).json({error:'Enter nonnegative anti-sniping trigger and hard stop buffer values.'});

    const transaction = db.transaction(() => {
      const current=db.prepare('SELECT status,edit_version FROM auctions WHERE id=?').get(auctionId) as any;
      if(current?.status!=='scheduled' || hasBids(db,auctionId) || current.edit_version!==existing.edit_version ||
        (edit_version!==undefined && current.edit_version!==edit_version))
        throw Object.assign(Error('Auction changed or bidding started. Reload before editing.'),{status:409});
      const previous=invited(db,auctionId);
      setVisibility(db,auctionId,req.body.bid_visibility);
      db.prepare(`
        UPDATE auctions 
        SET reschedule_required=0, edit_version=edit_version+1, title = ?, scheduled_start = ?, scheduled_end = ?, duration_minutes = ?,
            anti_sniping_minutes = ?, max_buffer_minutes = ?, current_end = ?,
            category = COALESCE(?, category),
            delivery_location = COALESCE(?, delivery_location),
            special_instructions = COALESCE(?, special_instructions),
            payment_terms = COALESCE(?, payment_terms),
            delivery_timeline = COALESCE(?, delivery_timeline),
            compliance_requirements = COALESCE(?, compliance_requirements)
        WHERE id = ?
      `).run(
        title ?? existing.title,
        start.toISOString(),
        end.toISOString(),
        duration,
        trigger,
        buffer,
        end.toISOString(),
        optionalTextUpdate(category),
        optionalTextUpdate(delivery_location),
        optionalTextUpdate(special_instructions),
        optionalTextUpdate(payment_terms),
        optionalTextUpdate(delivery_timeline),
        optionalTextUpdate(compliance_requirements),
        auctionId
      );

      if (Array.isArray(lots)) {
        db.prepare('DELETE FROM lots WHERE auction_id = ?').run(auctionId);
        lots.forEach((lot: any, index: number) => {
          db.prepare(`
            INSERT INTO lots (id, auction_id, lot_number, product_name, category, quantity, uom, start_price, reserve_price, bid_step, specifications)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            `lot_${auctionId}_${index + 1}`,
            auctionId,
            index + 1,
            lot.product_name,
            lot.category || 'Standard',
            lot.quantity,
            lot.uom || 'Units',
            lot.start_price,
            lot.reserve_price,
            lot.bid_decrement,
            String(lot.specifications || '').slice(0, 10000) || null
          );
        });
      }

      // Robust processing of customer vendors (custom or pool) + revoke removed supplier invites
      const keptVendorIds = new Set<string>();
      const pendingInvites = processAuctionVendors(
        db,
        auctionId,
        existing.customer_org_id,
        customerVendors,
        keptVendorIds
      );

      // A rescheduled future auction may outlive the original token expiry.
      refreshActiveInvitations(db, auctionId, Boolean(moving && !Array.isArray(customerVendors)));

      if (Array.isArray(customerVendors)) {
        const existingVendorInvites = db
          .prepare("SELECT id, vendor_id FROM auction_invites WHERE auction_id = ? AND role = 'vendor'")
          .all(auctionId) as Array<{ id: string; vendor_id: string }>;
        for (const inv of existingVendorInvites) {
          if (inv.vendor_id && !keptVendorIds.has(inv.vendor_id)) {
            db.prepare('UPDATE auction_invites SET is_revoked = 1 WHERE id = ?').run(inv.id);
          }
        }
      }

      const notification=existing.customer_org_id?persistNotification(db,{
        recipient_role: 'customer',
        ...responsibleRecipient(db,existing.customer_org_id,'auction',auctionId),
        title: `${existing.auction_type==='forward'?'Sale':'Purchase'} Tender Parameters Updated: ${auctionId}`,
        message: `NexTrade Desk updated the scheduled parameters and specifications for ${title || auctionId}.`,
        type: 'amendment_decision',
        reference_id: auctionId,
        target_url: `/customer/auctions/${encodeURIComponent(auctionId)}`,
      }):null;
      if(moving && start.getTime()<=Date.now()) throw Error('Choose a future start time.');
      recordSchedule(db,existing,(req as any).adminUser.userId,'Admin edit');
      supplierUpdate(db,auctionId,'changed',previous);
      return {pendingOnboarding:pendingInvites,notification,previous};
    });

    try {
      const {pendingOnboarding,notification,previous}=transaction.immediate();
      publishEdit(db,io,auctionId,previous);
      publishNotification(io??null,notification);

      if (pendingOnboarding.length > 0) {
        dispatchVendorOnboardingEmails(pendingOnboarding).catch((err) =>
          console.error('Supplier onboarding mail failed on auction update.')
        );
      }


      res.json({
        success: true,
        message: `Auction ${auctionId} updated successfully.`,
        notifiedVendors: previous.length>0 || invited(db,auctionId).length>0,
      });
    } catch (err: any) {
      res.status(err.status===409?409:400).json({ error: err.message });
    }
  });

  // 6. Invite Vendor & Generate Magic Link
  router.post('/auctions/:id/invite', (req, res) => {
    const { vendor_id, role } = req.body;
    const auctionId = req.params.id;
    try {
      const auctionState = db.prepare('SELECT status, current_end FROM auctions WHERE id = ?').get(auctionId) as any;
      if (!auctionState) return res.status(404).json({error:'Auction not found.'});
      if (isTerminalAuction(auctionState.status) || parseUtcTimestamp(auctionState.current_end).getTime() <= Date.now()) return res.status(409).json({error:'Cannot invite participants to an ended or cancelled auction.'});
      const inviteRole = role || 'vendor';
      if (!['vendor','customer_observer'].includes(inviteRole) || (inviteRole === 'vendor' ? !vendor_id : Boolean(vendor_id))) return res.status(400).json({error:'Invalid invitation role or supplier.'});
      if (vendor_id) {
        const vendor = db.prepare('SELECT status, approval_revoked FROM vendors WHERE id = ?').get(vendor_id) as any;
        if (!vendor || vendor.status === 'blacklisted' || vendor.approval_revoked) return res.status(400).json({error:'Supplier unavailable.'});
      }
      const invitation=db.transaction(()=>{
        const state=db.prepare('SELECT status,current_end,reschedule_required FROM auctions WHERE id=?').get(auctionId) as any;
        if(!state || state.reschedule_required || isTerminalAuction(state.status) || parseUtcTimestamp(state.current_end).getTime()<=Date.now()) return null;
        if(inviteRole==='vendor' && (state.status!=='scheduled'||hasBids(db,auctionId)) &&
          !db.prepare("SELECT 1 FROM auction_invites WHERE auction_id=? AND vendor_id=? AND role='vendor' AND is_revoked=0 AND julianday(expires_at)>julianday('now')").get(auctionId,vendor_id)) return null;
        const result=issueAuctionInvitation(db,auctionId,inviteRole,vendor_id||null);
        if(result.created && inviteRole==='vendor') db.prepare('UPDATE auctions SET edit_version=edit_version+1 WHERE id=?').run(auctionId);
        return result;
      }).immediate();
      if(!invitation) return res.status(409).json({error:'Reschedule a missed auction before inviting suppliers. New suppliers cannot join after bidding starts.'});
      const {token,created}=invitation;

      const baseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
      const accessUrl = buildAccessUrl(baseUrl, auctionId, token, inviteRole);

      let waUrl = null;
      if (vendor_id) {
        const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendor_id) as any;
        const auction = db.prepare('SELECT title, scheduled_start, auction_type FROM auctions WHERE id = ?').get(auctionId) as any;
        if (vendor && vendor.phone) {
          waUrl = buildWhatsAppShareUrl(vendor.phone, vendor.company_name, auctionId, accessUrl);
        }
        if (created && vendor && vendor.email && !isPlaceholderVendorEmail(vendor.email) && vendor.status === 'approved' && vendor.password_hash && auction) {
          sendAuctionInvitationEmail(vendor.email, vendor.company_name, auctionId, auction.title, auction.scheduled_start, accessUrl, auction.auction_type).catch(() => {});
        }
      }

      res.json({ success: true, token, accessUrl, waUrl });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7. Approve Vendor KYC
  router.post('/vendors/:id/approve', (req, res) => {
    try {
      const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.params.id) as any;
      if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

      // Enforce strict enterprise KYC requirement: GSTIN and PAN must be present
      if (!hasVerifiedLegalDetails(vendor)) {
        return res.status(400).json({
          error: `Cannot approve "${vendor.company_name}": A real email and valid matching GSTIN/PAN details are required. The supplier must complete their registration form.`,
        });
      }

      db.prepare("UPDATE vendors SET status = 'approved', approval_revoked = 0 WHERE id = ?").run(req.params.id);
      if (vendor.email && !isPlaceholderVendorEmail(vendor.email)) {
        const baseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
        if (vendor.password_hash) sendKycApprovalEmail(vendor.email, vendor.company_name, `${baseUrl}/vendor/login`).catch(() => {});
        else {
          const token = vendor.onboarding_token && parseUtcTimestamp(vendor.onboarding_token_expires_at).getTime() > Date.now() ? vendor.onboarding_token : 'vtok_' + generateMagicToken();
          db.prepare("UPDATE vendors SET onboarding_token=?, onboarding_token_expires_at=?, onboarding_type='pin_only' WHERE id=?").run(token,new Date(Date.now()+14*86400_000).toISOString(),vendor.id);
          sendSupplierOnboardingInviteEmail(vendor.email,vendor.company_name,buildVendorOnboardingUrl('pin_only',token,baseUrl),'pin_only').catch(() => {});
        }
      }
      res.json({ success: true, message: `Supplier "${vendor.company_name}" KYC approved successfully.` });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7a. Revoke Vendor Approval back to unregistered
  router.post('/vendors/:id/revoke', (req, res) => {
    try {
      const vendor = db.prepare('SELECT id FROM vendors WHERE id = ?').get(req.params.id);
      if (!vendor) return res.status(404).json({error:'Supplier not found.'});
      db.transaction(() => {
        db.prepare("UPDATE vendors SET status = 'unregistered', approval_revoked = 1, onboarding_token = NULL, onboarding_token_expires_at = NULL WHERE id = ?").run(req.params.id);
        // Old PIN sessions must never become valid again just because KYC is reapproved.
        db.prepare("DELETE FROM user_sessions WHERE role = 'vendor' AND (organization_id = ? OR user_id = ?)")
          .run(req.params.id, `usr_${req.params.id}`);
      })();
      // Drop private Socket.IO subscriptions immediately, not on the next poll.
      for (const peer of io?.sockets.sockets.values() || []) {
        if (typeof peer.data.revalidateRealtimeAccess === 'function') peer.data.revalidateRealtimeAccess();
      }
      res.json({ success: true, message: 'Supplier approval revoked. Status set to unregistered.' });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7a. Invite New Supplier (Track A: Email-Only or Track B: Pre-filled PIN Setup)
  router.post('/vendors/invite', async (req, res) => {
    try {
      const { email, company_name, contact_person, phone, gstin, pan, address, company_id } = req.body;
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return res.status(400).json({ error: 'Supplier email address is required.' });
      }

      const cleanEmail = email.trim().toLowerCase();
      let vendor = db.prepare('SELECT * FROM vendors WHERE LOWER(email) = ?').get(cleanEmail) as any;

      if (vendor?.status === 'blacklisted') {
        return res.status(403).json({
          error: `Supplier "${vendor.company_name}" is blacklisted and cannot be invited.`,
        });
      }

      if (company_id && !db.prepare('SELECT id FROM organizations WHERE id = ?').get(company_id)) return res.status(404).json({error:'Corporate client not found.'});
      // An explicit admin re-invitation may repair the legal profile of a revoked
      // supplier, but never restores approval or replaces an existing credential.
      if (vendor?.approval_revoked) {
        const repaired = {email:cleanEmail, contact_person:contact_person?.trim() || vendor.contact_person, phone:phone?.trim() || vendor.phone, gstin:gstin?.trim()?.toUpperCase() || vendor.gstin, pan:pan?.trim()?.toUpperCase() || vendor.pan};
        if (!hasVerifiedLegalDetails(repaired)) return res.status(403).json({error:'Supplier approval revoked. Provide valid legal details and explicitly approve KYC.'});
        db.prepare('UPDATE vendors SET contact_person=?, phone=?, gstin=?, pan=?, address=COALESCE(?,address) WHERE id=?').run(repaired.contact_person,repaired.phone,repaired.gstin,repaired.pan,address?.trim() || null,vendor.id);
        return res.json({success:true, vendor:{id:vendor.id,company_name:vendor.company_name,status:vendor.status}, inviteUrl:'', onboardingType:'revoked', emailSent:false, message:'Legal details saved. Supplier remains suspended until you explicitly approve KYC.'});
      }
      if (vendor?.password_hash || vendor?.status === 'pending_approval') {
        if (company_id) db.prepare('INSERT OR IGNORE INTO company_vendors (company_id, vendor_id) VALUES (?, ?)').run(company_id, vendor.id);
        return res.json({success:true, vendor:{id:vendor.id,company_name:vendor.company_name,status:vendor.status}, inviteUrl:`${process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`}/vendor/login`, onboardingType:'registered', emailSent:false, message:'Supplier already registered. Use the supplier login; existing credentials were preserved.'});
      }
      // Reuse existing valid token if still active, otherwise generate a fresh token
      let token = vendor?.onboarding_token;
      const isExpired = !vendor?.onboarding_token_expires_at || Date.parse(vendor.onboarding_token_expires_at) <= Date.now() || !Number.isFinite(Date.parse(vendor.onboarding_token_expires_at));
      if (!token || isExpired) {
        token = 'vtok_' + generateMagicToken();
      }

      // Keep previous tokens for audit only. Old tokens must never authenticate.
      const tokenHistory =
        vendor?.onboarding_token && vendor.onboarding_token !== token
          ? appendTokenHistory(vendor.token_history, vendor.onboarding_token)
          : appendTokenHistory(vendor?.token_history, null);

      const tokenExpiry = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      const effectiveGstin = gstin?.trim() ? gstin.trim().toUpperCase() : vendor?.gstin;
      const effectivePan = pan?.trim() ? pan.trim().toUpperCase() : vendor?.pan;
      const effectiveContact =
        contact_person?.trim() && contact_person.trim() !== 'Representative'
          ? contact_person.trim()
          : vendor?.contact_person && vendor.contact_person !== 'Representative'
            ? vendor.contact_person
            : null;
      const hasAllDetails = hasVerifiedLegalDetails({ email: cleanEmail, contact_person: effectiveContact, phone: phone?.trim() || vendor?.phone, gstin: effectiveGstin, pan: effectivePan });
      const onboardingType = hasAllDetails && (vendor?.status !== 'pending_approval') ? 'pin_only' : 'full';
      const initialStatus = hasAllDetails ? 'approved' : 'unregistered';

      if (!vendor) {
        const vId = `vnd_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        db.prepare(`
          INSERT INTO vendors (id, company_name, contact_person, email, phone, gstin, pan, address, onboarding_token, onboarding_type, onboarding_token_expires_at, token_history, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          vId,
          (company_name || cleanEmail.split('@')[0]).trim(),
          (contact_person || 'Representative').trim(),
          cleanEmail,
          (phone || 'N/A').trim(),
          gstin ? gstin.trim().toUpperCase() : null,
          pan ? pan.trim().toUpperCase() : null,
          address ? address.trim() : null,
          token,
          onboardingType,
          tokenExpiry,
          tokenHistory || null,
          initialStatus
        );
        vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vId) as any;
      } else {
        const promotedStatus =
          hasAllDetails ? 'approved' : 'unregistered';
        // Refresh token for existing vendor; historical tokens are never valid for onboarding
        db.prepare(`
          UPDATE vendors 
          SET onboarding_token = ?, onboarding_type = ?, onboarding_token_expires_at = ?,
              token_history = ?,
              status = ?,
              company_name = COALESCE(?, company_name),
              contact_person = COALESCE(?, contact_person),
              phone = COALESCE(?, phone),
              address = COALESCE(?, address),
              gstin = COALESCE(?, gstin),
              pan = COALESCE(?, pan)
          WHERE id = ?
        `).run(
          token,
          onboardingType,
          tokenExpiry,
          tokenHistory || null,
          promotedStatus,
          company_name ? company_name.trim() : null,
          effectiveContact,
          phone?.trim() || null,
          address?.trim() || null,
          gstin ? gstin.trim().toUpperCase() : null,
          pan ? pan.trim().toUpperCase() : null,
          vendor.id
        );
        vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendor.id) as any;
      }

      if (company_id) {
        db.prepare('INSERT OR IGNORE INTO company_vendors (company_id, vendor_id) VALUES (?, ?)').run(company_id, vendor.id);
      }

      const baseUrl = process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
      const inviteUrl =
        onboardingType === 'pin_only'
          ? `${baseUrl}/vendor/setup-pin?token=${token}`
          : `${baseUrl}/vendor/onboard?token=${token}`;

      // Dispatch automated transactional invitation email
      const emailResult = await sendSupplierOnboardingInviteEmail(cleanEmail, vendor.company_name, inviteUrl, onboardingType);

      res.json({
        success: true,
        vendor: { ...vendor, password_hash: undefined },
        token,
        onboardingType,
        inviteUrl,
        emailSent: emailResult.success,
        emailError: emailResult.error || null,
        message:
          onboardingType === 'pin_only'
            ? 'Supplier pre-registered! Link generated for PIN setup only.'
            : 'Supplier invited! Registration link generated for full KYC completion.',
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7b. Retrieve active Invite / Setup Link for any vendor
  router.get('/vendors/:id/invite-link', (req, res) => {
    try {
      const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(req.params.id) as any;
      if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

      if (vendor.approval_revoked || vendor.status === 'blacklisted') return res.status(403).json({error:'Supplier approval is suspended.'});
      if (vendor.password_hash || vendor.status === 'pending_approval') return res.json({success:true, onboardingType:'registered', inviteUrl:`${process.env.APP_BASE_URL || `http://localhost:${process.env.PORT || 3000}`}/vendor/login`});
      let token = vendor.onboarding_token;
      const tokenExpiry = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
      const expired = !vendor.onboarding_token_expires_at ||
        !Number.isFinite(Date.parse(vendor.onboarding_token_expires_at)) ||
        Date.parse(vendor.onboarding_token_expires_at) <= Date.now();
      if (!token || expired) {
        token = 'vtok_' + generateMagicToken();
        db.prepare(`UPDATE vendors
          SET onboarding_token = ?, onboarding_token_expires_at = ?, token_history = ? WHERE id = ?`).run(
          token, tokenExpiry, appendTokenHistory(vendor.token_history, vendor.onboarding_token), vendor.id
        );
      }

      const onboardingType = resolveOnboardingType(vendor);
      const inviteUrl = buildVendorOnboardingUrl(onboardingType, token);

      res.json({
        success: true,
        token,
        onboardingType,
        inviteUrl,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 7c. Delete or Deactivate Vendor
  router.delete('/vendors/:id', (req, res) => {
    try {
      const vendorId = req.params.id;
      const vendor = db.prepare('SELECT * FROM vendors WHERE id = ?').get(vendorId) as any;
      if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

      const bidRow = db.prepare('SELECT count(*) as count FROM bids WHERE vendor_id = ?').get(vendorId) as any;
      const bidCount = bidRow?.count || 0;

      const isForce = req.query.force === 'true';
      if (isForce && db.prepare("SELECT 1 FROM bids b JOIN lots l ON l.id=b.lot_id JOIN auctions a ON a.id=l.auction_id WHERE b.vendor_id=? AND a.status IN ('live','extended') LIMIT 1").get(vendorId)) return res.status(409).json({error:'Cannot force-delete a supplier with active bidding history. Deactivate instead.'});
      const action = req.query.action as string;

      // Handle Safe Deactivation / Blacklisting
      if (action === 'deactivate') {
        db.transaction(() => {
          db.prepare("UPDATE vendors SET status = 'blacklisted', approval_revoked = 1, onboarding_token = NULL, onboarding_token_expires_at = NULL WHERE id = ?").run(vendorId);
          db.prepare('UPDATE auction_invites SET is_revoked = 1 WHERE vendor_id = ?').run(vendorId);
          db.prepare('DELETE FROM user_sessions WHERE user_id = ? OR organization_id = ?').run(`usr_${vendorId}`, vendorId);
        })();
        // Session deletion must take effect for live socket listeners before
        // this administration action is reported successful.
        for (const peer of io?.sockets.sockets.values() || []) {
          if (typeof peer.data.revalidateRealtimeAccess === 'function') peer.data.revalidateRealtimeAccess();
        }
        return res.json({
          success: true,
          action: 'deactivated',
          message: `Supplier "${vendor.company_name}" has been deactivated and blacklisted from active auctions.`,
        });
      }

      // If supplier has placed bids and force is not specified, return 409 Conflict
      if (bidCount > 0 && !isForce) {
        const aucRow = db
          .prepare(
            'SELECT count(DISTINCT l.auction_id) as count FROM bids b JOIN lots l ON b.lot_id = l.id WHERE b.vendor_id = ?'
          )
          .get(vendorId) as any;
        const auctionCount = aucRow?.count || 0;
        return res.status(409).json({
          conflict: true,
          hasBids: true,
          bidCount,
          auctionCount,
          companyName: vendor.company_name,
          error: `Supplier "${vendor.company_name}" has placed ${bidCount} bids in ${auctionCount} past tenders. Deleting them directly will alter historical audit records. You can Deactivate them safely, or Force Delete to permanently remove all historical bid records.`,
        });
      }

      // Hard Delete Transaction
      const deleteTx = db.transaction(() => {
        if (isForce) {
          const affected = db.prepare('SELECT DISTINCT lot_id FROM bids WHERE vendor_id = ? UNION SELECT id FROM lots WHERE current_leading_bidder_id = ?').all(vendorId, vendorId) as {lot_id:string}[];
          const removed = db.prepare('DELETE FROM bids WHERE vendor_id = ?').run(vendorId);
          const deletion=db.prepare('INSERT INTO supplier_deletion_audit(vendor_id,admin_user_id,removed_bid_count,affected_lots_json) VALUES(?,?,?,?)')
            .run(vendorId,(req as any).adminUser.userId,removed.changes,JSON.stringify(affected.map(row=>row.lot_id)));
          reviseSettlements(db,deletion.lastInsertRowid);
          for (const {lot_id} of affected) {
            const next = db.prepare(`SELECT b.vendor_id,b.amount FROM bids b
              JOIN lots l ON b.lot_id=l.id JOIN auctions a ON a.id=l.auction_id
              WHERE b.lot_id=? ORDER BY CASE a.auction_type WHEN 'forward' THEN -b.amount ELSE b.amount END,b.id LIMIT 1`)
              .get(lot_id) as {vendor_id:string; amount:number} | undefined;
            db.prepare('UPDATE lots SET current_leading_bidder_id = ?, current_best_bid = ? WHERE id = ?').run(next?.vendor_id ?? null, next?.amount ?? null, lot_id);
          }
        }
        db.prepare('DELETE FROM auction_invites WHERE vendor_id = ?').run(vendorId);
        db.prepare('DELETE FROM company_vendors WHERE vendor_id = ?').run(vendorId);
        db.prepare("DELETE FROM user_sessions WHERE user_id = ? OR organization_id = ?").run(`usr_${vendorId}`, vendorId);
        db.prepare("DELETE FROM platform_users WHERE id = ? AND role = 'vendor'").run(`usr_${vendorId}`);
        db.prepare('DELETE FROM vendors WHERE id = ?').run(vendorId);
      });

      deleteTx();
      for (const peer of io?.sockets.sockets.values() || []) {
        if (typeof peer.data.revalidateRealtimeAccess === 'function') peer.data.revalidateRealtimeAccess();
      }

      res.json({
        success: true,
        deleted: true,
        message: `Supplier "${vendor.company_name}" has been permanently deleted.`,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // 8. Generate & Download Official Settlement PDF Report
  router.get('/auctions/:id/pdf', async (req, res) => {
    const auction = db.prepare(`
      SELECT a.*, o.name as company_name, o.gstin 
      FROM auctions a 
      LEFT JOIN organizations o ON a.customer_org_id = o.id 
      WHERE a.id = ?
    `).get(req.params.id) as any;

    if (!auction) return res.status(404).send('Auction not found');

    // A settlement outcome must never be presented as final while bidding is open.
    if ((auction.status === 'live' || auction.status === 'extended') &&
        Date.now() >= parseUtcTimestamp(auction.current_end).getTime()) {
      closeExpiredAuction(db, auction.id, io);
      auction.status = 'ended';
    }
    if (auction.status !== 'ended') {
      return res.status(400).json({
        error: 'Settlement PDF is available only after the auction has concluded.',
      });
    }

    return downloadSettlement(db,auction.id,res,'Auction-Report');
  });

  return router;
}
