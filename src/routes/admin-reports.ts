import type {Router,Response} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {parseUtcTimestamp,closeExpiredAuction} from '../auction-repository.js';
import {scopedReportPath} from '../pdf-storage.js';
import {generateVendorCertificatePdf,type VendorCertificateData} from '../vendor-report-generator.js';

type Supplier = {id:string; company_name:string; email:string; contact_person:string; gstin:string; pan:string};
type EventRow = {id:string; title:string; customer_org_name:string; current_end:string; status:string};
const fileSafe = (value:string) => value.replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,100);

async function cancellation(res:Response, auction:EventRow, vendor?:Supplier) {
  const PDFDocument = (await import('pdfkit')).default;
  const pdf = new PDFDocument({ size: 'A4', margin: 55 });
  res.setHeader('Content-Type', 'application/pdf');
  res.attachment('Cancellation_'+fileSafe(auction.id)+(vendor?'_'+fileSafe(vendor.id):'')+'.pdf');
  pdf.pipe(res);
  pdf.fontSize(19).text('NEXTRADE AUCTIONS - CANCELLATION NOTICE');
  pdf.moveDown().fontSize(11).text(`Auction: ${auction.id}`);
  pdf.text(`Tender: ${auction.title}`);
  if (vendor) pdf.text(`Supplier: ${vendor.company_name}`);
  pdf.text(`Buyer: ${auction.customer_org_name || 'Enterprise Client'}`);
  pdf.moveDown().text('This auction was cancelled. No winning supplier or purchase order is implied by any recorded bids.');
  pdf.moveDown().fontSize(9).text(`Generated: ${new Date().toISOString()}`);
  pdf.end();
}

// Mounted only under the authenticated /api/admin router. Use the same
// invitation and eligibility checks for listing and direct PDF requests.
export function registerReportRoutes(router:Router, db:Database.Database, io?:Server) {
  const eligible = ` FROM vendors v WHERE v.status='approved' AND v.approval_revoked=0
    AND EXISTS (SELECT 1 FROM auction_invites i WHERE i.auction_id=? AND i.vendor_id=v.id
      AND i.role='vendor' AND i.is_revoked=0)`;
  function closed(id:string,res:Response) {
    res.set('Cache-Control','private, no-store');
    const auction=db.prepare(`SELECT a.id,a.title,a.current_end,a.status,o.name AS customer_org_name
      FROM auctions a LEFT JOIN organizations o ON o.id=a.customer_org_id WHERE a.id=?`).get(id) as EventRow|undefined;
    if (!auction) {res.status(404).json({error:'Auction not found.'});return;}
    if (['live','extended'].includes(auction.status) && parseUtcTimestamp(auction.current_end).getTime()<=Date.now()) {
      closeExpiredAuction(db,id,io);
      auction.status=db.prepare('SELECT status FROM auctions WHERE id=?').pluck().get(id) as string;
    }
    if (auction.status!=='ended' && auction.status!=='cancelled') {
      res.status(400).json({error:'Reports are available only after close.'});return;
    }
    return auction;
  }

  router.get('/auctions/:id/cancellation.pdf',async (req,res)=>{
    const auction=closed(req.params.id,res);
    if (!auction) return;
    if (auction.status!=='cancelled') return res.status(400).json({error:'Auction is not cancelled.'});
    await cancellation(res,auction);
  });

  router.get('/auctions/:id/vendor-reports',(req,res)=>{
    if (!closed(req.params.id,res)) return;
    res.json(db.prepare('SELECT v.id,v.company_name AS name'+eligible+' ORDER BY v.company_name COLLATE NOCASE,v.id').all(req.params.id));
  });

  router.get('/auctions/:id/vendor-reports/:vendorId',async (req,res)=>{
    const {id:auctionId,vendorId}=req.params;
    const auction=closed(auctionId,res);
    if (!auction) return;
    const vendor=db.prepare('SELECT v.id,v.company_name,v.email,v.contact_person,v.gstin,v.pan'+eligible+' AND v.id=?')
      .get(auctionId,vendorId) as Supplier|undefined;
    if (!vendor) return res.status(404).json({error:'No eligible supplier for this auction.'});
    if (auction.status==='cancelled') return cancellation(res,auction,vendor);
    // Fetch lots and determine my wins and last bids
    const lots = db.prepare(`
      SELECT * FROM lots WHERE auction_id = ? ORDER BY lot_number ASC
    `).all(auctionId) as any[];

    const lotSummaries = lots.map((l) => {
      const myLastBidRow = db.prepare(`
        SELECT amount FROM bids WHERE lot_id = ? AND vendor_id = ? ORDER BY amount ASC LIMIT 1
      `).get(l.id, vendorId) as any;

      return {
        lotNumber: l.lot_number,
        productName: l.product_name,
        quantity: l.quantity,
        uom: l.uom,
        // A supplier may see its own current L1 offer, not a rival's confidential price.
        winningL1Bid: l.current_l1_vendor_id === vendorId ? (l.current_lowest_bid ?? null) : null,
        hasBids: l.current_lowest_bid !== null,
        isMyWin: l.current_l1_vendor_id === vendorId,
        myLastBid: myLastBidRow?.amount ?? null,
        status: l.status,
      };
    });

    // Fetch all bids placed by this vendor in this auction
    const myBidsHistory = db.prepare(`
      SELECT b.amount, b.created_at as timestamp, l.lot_number as lotNumber, l.product_name as productName
      FROM bids b
      JOIN lots l ON b.lot_id = l.id
      WHERE l.auction_id = ? AND b.vendor_id = ?
      ORDER BY b.created_at DESC
    `).all(auctionId, vendorId) as any[];

    const certificateData: VendorCertificateData = {
      auctionId: auction.id,
      auctionTitle: auction.title,
      customerOrgName: auction.customer_org_name || 'Enterprise Client',
      vendorId: vendor.id,
      vendorCompanyName: vendor.company_name,
      vendorContactPerson: vendor.contact_person,
      vendorEmail: vendor.email,
      vendorGstin: vendor.gstin,
      vendorPan: vendor.pan,
      concludedAt: auction.current_end,
      lots: lotSummaries,
      myBidsHistory,
    };

    const filename = `Supplier_Certificate_${fileSafe(auction.id)}_${fileSafe(vendor.id)}.pdf`;
    const outputPath = scopedReportPath('data/reports', filename, auction.id, vendor.id);

    await generateVendorCertificatePdf(certificateData, outputPath);

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.sendFile(outputPath, {cacheControl:false});
  });
}
