import {scopedReportPath, writePdfAtomically} from './pdf-storage.js';
import PDFDocument from 'pdfkit';
import Database from 'better-sqlite3';
import { computeEventOutcome, type EventOutcomeReport, type LotSettlementInput } from './auction-outcome.js';
import { parseUtcTimestamp } from './auction-repository.js';

/**
 * A buyer-facing condensed PDF, NOT an export of the immutable bids table.
 * Important lot outcomes are rendered before optional bid history. If a table
 * cannot fit its section's page budget we disclose the omitted row count.
 * A fixed per-section budget ensures even unusually large auctions never
 * make PDFKit generate hundreds of pages.
 */
export const MAX_AUCTION_REPORT_PAGES = 8;
const LEFT = 48;
const CONTENT_WIDTH = 499;
const TABLE_BOTTOM = 731; // reserve room for explicit "omitted" notice
const NAVY = '#1e2238';
const DARK = '#0f172a';
const MUTED = '#475569';

export interface ReportAuctionMetadata {
  auctionId: string;
  companyName: string;
  /** BUYER organization's GSTIN, never NexTrade's GSTIN. */
  gstin: string;
  scheduledStart: string;
  /** Existing field name retained for compatibility; represents configured/extended end. */
  actualEnd: string;
  auctionType: string;
  currency: string;
  platformUrl: string;
  auctionMethod?: string;
  auctionCategory?: string;
}

export interface AuctionReportLotDetail {
  lotId: string;
  lotNumber: number;
  startPrice: number;
  decrement: number;
}

export interface AuctionReportBidHistory {
  lotName: string;
  vendorName: string;
  amount: number;
  timestamp: Date;
}

export interface AuctionReportDetails {
  lots?: AuctionReportLotDetail[];
  recentBids?: AuctionReportBidHistory[]; // newest first; full history always stays in SQLite
  paymentTerms?: string | null;
  deliveryTimeline?: string | null;
  deliveryLocation?: string | null;
  complianceRequirements?: string | null;
  specialInstructions?: string | null;
}

function money(value: number): string {
  return Number.isFinite(value) ? `INR ${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'N/A';
}

function formatIst(date: Date): string {
  if (!Number.isFinite(date.getTime())) return 'Not available';
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(date)} IST`;
}

/** Fit to the target CELL without allowing PDFKit to create overflow pages. */
function fitted(doc: PDFKit.PDFDocument, raw: unknown, width: number, lineCount = 2): string[] {
  const text = String(raw ?? 'N/A').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim() || 'N/A';
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  const fits = (s: string) => doc.widthOfString(s) <= width;
  for (let word of words) {
    // Prevent a very long unbroken URL/email from overpainting adjacent cells.
    while (!fits(word) && word.length > 1) {
      let take = 1;
      while (take < word.length && fits(word.slice(0, take + 1))) take++;
      if (current) { lines.push(current); current = ''; }
      lines.push(word.slice(0, take));
      word = word.slice(take);
      if (lines.length >= lineCount) break;
    }
    if (lines.length >= lineCount) break;
    const proposed = current ? `${current} ${word}` : word;
    if (fits(proposed)) current = proposed;
    else { lines.push(current); current = word; }
    if (lines.length >= lineCount) break;
  }
  if (current && lines.length < lineCount) lines.push(current);
  if (lines.length === 0) lines.push('N/A');
  // Mark shortened cells; detailed source data remains in the database.
  const used = lines.join(' ');
  if (used !== text && lines.length) {
    const last = lines.length - 1;
    let ending = lines[last];
    while (ending && !fits(ending + '...')) ending = ending.slice(0, -1);
    lines[last] = ending + '...';
  }
  return lines.slice(0, lineCount);
}

function cellText(doc: PDFKit.PDFDocument, text: unknown, x: number, y: number, width: number,
  size = 8, maxLines = 2, bold = false, color = MUTED): void {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
  const lines = fitted(doc, text, width, maxLines);
  lines.forEach((line, i) => {
    doc.text(line, x, y + i * (size + 2), { lineBreak: false, width });
  });
}

function drawHeader(doc: PDFKit.PDFDocument, metadata: ReportAuctionMetadata): void {
  cellText(doc, 'NexTrade Auctions Pvt Ltd', LEFT, 43, 320, 12, 1, true, NAVY);
  // Do not label the corporate buyer's GSTIN as NexTrade's GSTIN.
  cellText(doc, metadata.platformUrl, LEFT, 61, CONTENT_WIDTH, 8.5, 1, false, '#64748b');
  doc.moveTo(LEFT, 79).lineTo(LEFT + CONTENT_WIDTH, 79).strokeColor('#cbd5e1').stroke();
  doc.y = 96;
}

function page(doc: PDFKit.PDFDocument, metadata: ReportAuctionMetadata, heading: string): void {
  doc.addPage();
  drawHeader(doc, metadata);
  cellText(doc, heading, LEFT, doc.y, CONTENT_WIDTH, 14, 1, true, DARK);
  doc.y += 27;
}

function note(doc: PDFKit.PDFDocument, message: string, y: number, danger = false): void {
  doc.rect(LEFT, y, CONTENT_WIDTH, 26).fill(danger ? '#fff7ed' : '#eff6ff');
  cellText(doc, message, LEFT + 8, y + 7, CONTENT_WIDTH - 16, 8.3, 1, false,
    danger ? '#9a3412' : '#1e40af');
  doc.y = Math.max(doc.y, y + 29);
}

function sectionTitle(doc: PDFKit.PDFDocument, label: string): void {
  cellText(doc, label, LEFT, doc.y, CONTENT_WIDTH, 11, 1, true, DARK);
  doc.y += 24;
}

/**
 * Render a single table across at most maxPages allocated to this section.
 * Table cells have a fixed safe height; if a page budget is exhausted, we show
 * the omitted count instead of adding pages or drawing outside the page.
 */
function table(doc: PDFKit.PDFDocument, metadata: ReportAuctionMetadata, title: string,
  headings: string[], data: string[][], widths: number[], maxPages: number,
  rowHeight = 28, overallRowCount = data.length): { drawn: number; omitted: number } {
  if (widths.reduce((sum, w) => sum + w, 0) !== CONTENT_WIDTH) {
    throw new Error(`Incorrect report column widths for ${title}`);
  }
  let pagesUsed = 1;
  let drawn = 0;
  const drawHeading = () => {
    const y = doc.y;
    doc.rect(LEFT, y, CONTENT_WIDTH, 27).fill(NAVY);
    let x = LEFT;
    headings.forEach((h, i) => {
      cellText(doc, h, x + 5, y + 6, widths[i] - 10, 7.5, 2, true, '#ffffff');
      x += widths[i];
    });
    doc.y = y + 27;
  };
  drawHeading();
  for (let idx = 0; idx < data.length; idx++) {
    if (doc.y + rowHeight > TABLE_BOTTOM) {
      if (pagesUsed >= maxPages) break;
      page(doc, metadata, `${title} (continued)`);
      pagesUsed++;
      drawHeading();
    }
    const y = doc.y;
    if (drawn % 2 === 1) doc.rect(LEFT, y, CONTENT_WIDTH, rowHeight).fill('#f8fafc');
    doc.rect(LEFT, y, CONTENT_WIDTH, rowHeight).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
    let x = LEFT;
    data[idx].forEach((c, i) => {
      cellText(doc, c, x + 5, y + 5, widths[i] - 10, 7.75, 2, false, MUTED);
      x += widths[i];
    });
    doc.y = y + rowHeight;
    drawn++;
  }
  const omitted = Math.max(0, overallRowCount - drawn);
  if (omitted) note(doc, `${omitted} earlier/additional entries omitted from this PDF; all original records remain stored.`, 740, true);
  else doc.y += 8;
  return { drawn, omitted };
}

function cards(doc: PDFKit.PDFDocument, stats: Array<[string, string]>): void {
  const y = doc.y;
  const w = (CONTENT_WIDTH - 18) / 4;
  stats.forEach(([label, value], i) => {
    const x = LEFT + i * (w + 6);
    doc.rect(x, y, w, 49).fill('#f1f5f9');
    cellText(doc, label, x + 7, y + 7, w - 14, 7.5, 1, false, '#475569');
    cellText(doc, value, x + 7, y + 23, w - 14, 11, 1, true, DARK);
  });
  doc.y = y + 62;
}

function drawTerms(doc: PDFKit.PDFDocument, details: AuctionReportDetails, optionalOmissions = ''): void {
  if (optionalOmissions) {
    note(doc, optionalOmissions, doc.y, true);
    doc.y += 6;
  }
  sectionTitle(doc, 'Auction-specific commercial conditions');
  const items: Array<[string, string | undefined | null]> = [
    ['Payment terms', details.paymentTerms],
    ['Delivery timeline', details.deliveryTimeline],
    ['Delivery location', details.deliveryLocation],
    ['Compliance requirements', details.complianceRequirements],
    ['Special instructions', details.specialInstructions],
  ];
  for (const [label, value] of items) {
    const y = doc.y;
    cellText(doc, label, LEFT, y, 174, 9, 1, true, DARK);
    cellText(doc, value?.trim() || 'Not specified in the auction record', LEFT + 177, y,
      CONTENT_WIDTH - 177, 8.6, 3, false, MUTED);
    doc.moveTo(LEFT, y + 49).lineTo(LEFT + CONTENT_WIDTH, y + 49).strokeColor('#e2e8f0').stroke();
    doc.y = y + 55;
  }
  sectionTitle(doc, 'Commercial and tax interpretation');
  for (const line of [
    'Bids are shown before taxes unless the auction-specific conditions state otherwise.',
    'Applicable taxes and duties follow the final purchase order and governing law.',
    'L1 is the lowest eligible offer, not a confirmed award. Buyer confirmation is required.',
    'L2 is a standby offer only; no automatic award or fixed 48-hour rule is implied.',
    'EMD transactions are not tracked in this report; no wallet release or conversion is claimed.',
  ]) {
    cellText(doc, `- ${line}`, LEFT + 5, doc.y, CONTENT_WIDTH - 10, 8.1, 2);
    doc.y += 21;
  }
  doc.y += 9;
  sectionTitle(doc, 'Platform disclaimer');
  cellText(doc,
    'System-generated buyer-side auction summary. NexTrade Auctions is a digital auction facilitator. ' +
    'Indicated savings are estimates against the reserve benchmark, not realized contractual savings. ' +
    'Final award, taxes, delivery and settlement require buyer confirmation.',
    LEFT, doc.y, CONTENT_WIDTH, 8.5, 4, false, MUTED);
}

/** Public generator kept compatible with existing callers and tests. */
export function generateAuctionReportPdf(
  metadata: ReportAuctionMetadata,
  outcome: EventOutcomeReport,
  outputFilePath: string,
  details: AuctionReportDetails = {}
): Promise<string> {
  const doc = new PDFDocument({ size: 'A4', autoFirstPage: false, bufferPages: true,
    margins: { top: 40, right: 40, bottom: 24, left: 40 } });
  return writePdfAtomically(doc, outputFilePath, () => {
      // 1: cover
      doc.addPage();
      doc.rect(0, 0, doc.page.width, 144).fill(NAVY);
      cellText(doc, 'NEXTRADE AUCTIONS', LEFT, 47, CONTENT_WIDTH, 27, 1, true, '#ffffff');
      cellText(doc, 'Digital Procurement & Asset Auction Platform', LEFT, 92, CONTENT_WIDTH, 11, 1, false, '#e2e8f0');
      cellText(doc, 'AUCTION REPORT', LEFT, 261, CONTENT_WIDTH, 32, 1, true, NAVY);
      cellText(doc, `Auction ID: ${metadata.auctionId}`, LEFT, 327, CONTENT_WIDTH, 17, 1, true, DARK);
      cellText(doc, `Host buyer: ${metadata.companyName}`, LEFT, 359, CONTENT_WIDTH, 12, 2);
      cellText(doc, `Generated: ${formatIst(new Date())}`, LEFT, 417, CONTENT_WIDTH, 11);
      cellText(doc, 'Condensed buyer settlement and bidding-audit summary', LEFT, 473, CONTENT_WIDTH, 11);
      cellText(doc, `Maximum ${MAX_AUCTION_REPORT_PAGES} pages. Older bid-history lines may be omitted; no database bids are deleted.`,
        LEFT, 512, CONTENT_WIDTH, 9, 2);

      // 2-3: overview + lot details
      page(doc, metadata, 'Executive Auction Result Summary');
      const summary = [
        ['Auction ID', metadata.auctionId],
        ['Buyer company', metadata.companyName],
        ['Buyer GSTIN', metadata.gstin?.trim() && metadata.gstin !== 'Not Provided' ? metadata.gstin : 'Not supplied'],
        ['Auction start (IST)', metadata.scheduledStart],
        ['Configured/extended end (IST)', metadata.actualEnd],
        ['Auction type / method', `${metadata.auctionType} / ${metadata.auctionMethod || 'Online'}`],
        ['Currency / category', `${metadata.currency} / ${metadata.auctionCategory || 'General Procurement'}`],
        ['Platform', metadata.platformUrl],
      ];
      const sy = doc.y;
      for (const [k, v] of summary) {
        cellText(doc, k, LEFT + 5, doc.y, 168, 8.1, 1, true, DARK);
        cellText(doc, v, LEFT + 182, doc.y, CONTENT_WIDTH - 187, 8.1, 1);
        doc.y += 21;
      }
      doc.y = Math.max(doc.y, sy + 168) + 10;
      const bidTotal = outcome.lots.reduce((a, l) => a + l.totalBidsCount, 0);
      cards(doc, [
        ['Lots', String(outcome.lots.length)],
        ['Total bids', String(bidTotal)],
        ['Reserve met', String(outcome.salesCompletedCount)],
        ['Reserve not met', String(outcome.reserveNotMetCount)],
      ]);
      sectionTitle(doc, 'List of Auction Items');
      const detailsByLot = new Map((details.lots ?? []).map((l) => [l.lotId, l]));
      const itemRows = outcome.lots.map((l, i) => {
        const d = detailsByLot.get(l.lotId);
        return [
          String(d?.lotNumber ?? i + 1), l.productName, `${l.quantity} ${l.uom}`,
          d ? money(d.startPrice) : 'N/A', money(l.reservePrice),
          d ? money(d.decrement) : 'N/A', l.l1Winner ? money(l.l1Winner.amount) : 'No bids',
        ];
      });
      table(doc, metadata, 'List of Auction Items', ['Lot', 'Product', 'Quantity', 'Ceiling', 'Reserve', 'Step', 'Lowest bid'],
        itemRows, [31, 142, 65, 67, 67, 52, 75], outcome.lots.length > 25 ? 3 : 2, 27);

      // 3-5: outcome and financial summaries (up to 2 pages)
      page(doc, metadata, 'Auction Outcome & Indicative Savings');
      cards(doc, [
        ['Reserve met', String(outcome.salesCompletedCount)],
        ['Reserve not met', String(outcome.reserveNotMetCount)],
        ['No bid lots', String(outcome.noBidsCount)],
        ['Total bids', String(bidTotal)],
      ]);
      const totalReserve = outcome.lots.filter(l => l.reserveMet)
        .reduce((sum, l) => sum + l.reservePrice * l.quantity, 0);
      const totalSavings = outcome.totalEventSavings;
      const percent = totalReserve > 0 ? `${(100 * totalSavings / totalReserve).toFixed(2)}%` : 'N/A';
      note(doc, `Indicative savings vs reserve: ${money(totalSavings)} (${percent} on reserve-met lots). Not an awarded spend.`, doc.y);
      doc.y += 10;
      const outcomeRows = outcome.lots.map((l, i) => [
        `${detailsByLot.get(l.lotId)?.lotNumber ?? i + 1}. ${l.productName}`,
        l.status === 'sale_completed' ? 'Reserve met' : l.status === 'reserve_not_met' ? 'Reserve not met' : 'No bids',
        l.l1Winner ? `${l.l1Winner.vendorName} ${money(l.l1Winner.amount)}` : 'None',
        l.l2Standby ? `${l.l2Standby.vendorName} (+${money(l.l2PriceDelta ?? 0)})` : 'None',
        `${money(l.unitSavings)}/unit; ${money(l.totalSavings)} total`,
      ]);
      table(doc, metadata, 'Auction Outcome & Indicative Savings',
        ['Lot / product', 'Result', 'L1 lowest offer', 'L2 standby offer', 'Indicative savings'],
        outcomeRows, [104, 83, 116, 108, 88], outcome.lots.length > 25 ? 3 : 2, 30);

      // Ranked offers: a bidder's lowest individual offer appears once per lot.
      const rankingRows: string[][] = [];
      outcome.lots.forEach((l, i) => {
        const ranks = [
          ...(l.l1Winner ? [{ vendorId: l.l1Winner.vendorId, vendorName: l.l1Winner.vendorName,
            bestBid: l.l1Winner.amount }] : []),
          ...l.outbidVendors,
        ];
        ranks.forEach((r, n) => rankingRows.push([
          String(detailsByLot.get(l.lotId)?.lotNumber ?? i + 1),
          l.productName, `L${n + 1}`, r.vendorName, money(r.bestBid),
          n === 0 ? (l.reserveMet ? 'Lowest; reserve met' : 'Lowest; reserve NOT met') : 'Outbid',
        ]));
      });
      const hasSpaceForOptionalPage = () => doc.bufferedPageRange().count < MAX_AUCTION_REPORT_PAGES - 1;
      let omittedRankings = 0;
      let omittedHistory = 0;
      if (rankingRows.length && hasSpaceForOptionalPage()) {
        page(doc, metadata, 'Ranked Supplier Offers (Best Bid per Supplier)');
        cellText(doc, 'All suppliers are ranked by their best offer for each lot; repeat offers are excluded here.',
          LEFT, doc.y, CONTENT_WIDTH, 9, 2);
        doc.y += 28;
        const ranked = table(doc, metadata, 'Ranked Supplier Offers',
          ['Lot', 'Product', 'Rank', 'Supplier', 'Best bid', 'Status'], rankingRows,
          [34, 125, 42, 124, 85, 89], 1, 27);
        omittedRankings = ranked.omitted;
      } else omittedRankings = rankingRows.length;

      // Newest-first short history. The oldest records are the first to disappear
      // from the PDF, not from bids in SQLite.
      const recent = details.recentBids ?? [];
      if (bidTotal > 0 && recent.length && hasSpaceForOptionalPage()) {
        page(doc, metadata, 'Recent Bid Activity (Newest First)');
        cellText(doc, `Total bid records in auction: ${bidTotal}. This section displays only recent activity within the page limit.`,
          LEFT, doc.y, CONTENT_WIDTH, 9, 2);
        doc.y += 29;
        const recentRows = recent.map((b, i) => [
          String(i + 1), b.lotName, b.vendorName, money(b.amount), formatIst(b.timestamp),
        ]);
        const history = table(doc, metadata, 'Recent Bid Activity',
          ['#', 'Product', 'Supplier', 'Bid amount', 'Time (IST)'],
          recentRows, [32, 129, 134, 95, 109], 1, 26, bidTotal);
        omittedHistory = history.omitted;
      } else omittedHistory = bidTotal;

      // Last page always reserved for contractual context and disclaimer.
      page(doc, metadata, 'Commercial Terms & Report Limitations');
      const skipped = [
        omittedRankings === rankingRows.length && omittedRankings ? `${omittedRankings} ranked offers` : '',
        omittedHistory === bidTotal && omittedHistory ? `${omittedHistory} detailed bid records` : '',
      ].filter(Boolean);
      drawTerms(doc, details, skipped.length ?
        `Page cap: skipped optional ${skipped.join(' and ')} to prioritize lot outcomes. Full data remains stored.` : '');

      const pageRange = doc.bufferedPageRange();
      if (pageRange.count > MAX_AUCTION_REPORT_PAGES) {
        throw new Error(`Report pagination exceeded ${MAX_AUCTION_REPORT_PAGES}-page limit (${pageRange.count}).`);
      }
      for (let i = pageRange.start; i < pageRange.start + pageRange.count; i++) {
        doc.switchToPage(i);
        doc.moveTo(LEFT, 787).lineTo(LEFT + CONTENT_WIDTH, 787).strokeColor('#e2e8f0').stroke();
        cellText(doc, `${metadata.auctionId} | Buyer-side report | ${i + 1} of ${pageRange.count}`,
          LEFT, 798, CONTENT_WIDTH, 8, 1, false, '#64748b');
      }
  });
}

/**
 * Reads the existing immutable SQLite bid trail and auction terms; no schema or
 * bid data is changed. A bounded recent-history query prevents large audits
 * from consuming memory, but totals use the full bid set.
 */
export async function generateAuctionSettlementPdfFromDb(
  db: Database.Database,
  auction: {
    id: string; company_name?: string | null; gstin?: string | null;
    scheduled_start: string; current_end: string;
    category?: string | null; payment_terms?: string | null;
    delivery_location?: string | null; delivery_timeline?: string | null;
    compliance_requirements?: string | null; special_instructions?: string | null;
  },
  outputFilePath: string = scopedReportPath('storage/reports', `Auction-Report-${String(auction.id).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0,100)}.pdf`, auction.id)
): Promise<string> {
  const lots = db.prepare('SELECT * FROM lots WHERE auction_id = ? ORDER BY lot_number ASC').all(auction.id) as any[];
  const lotInputs: LotSettlementInput[] = lots.map(l => {
    const bids = db.prepare(`
      SELECT b.vendor_id as vendorId, v.company_name as vendorName,
             b.amount, b.created_at as timestamp
      FROM bids b LEFT JOIN vendors v ON b.vendor_id = v.id
      WHERE b.lot_id = ? ORDER BY b.amount ASC, b.created_at ASC, b.id ASC
    `).all(l.id) as any[];
    return {
      lotId: l.id, productName: l.product_name, quantity: l.quantity, uom: l.uom,
      reservePrice: l.reserve_price,
      bids: bids.map(b => ({ ...b, vendorName: b.vendorName || 'Unknown supplier',
        timestamp: parseUtcTimestamp(b.timestamp) })),
    };
  });
  const outcome = computeEventOutcome(auction.id, lotInputs);
  const recent = db.prepare(`
    SELECT l.product_name as lotName, v.company_name as vendorName, b.amount, b.created_at as timestamp
    FROM bids b JOIN lots l ON l.id = b.lot_id
    LEFT JOIN vendors v ON v.id = b.vendor_id
    WHERE l.auction_id = ?
    ORDER BY b.created_at DESC, b.id DESC LIMIT 120
  `).all(auction.id) as any[];
  const platform = (process.env.APP_BASE_URL?.trim() || 'NexTrade Auctions Portal')
    .replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return generateAuctionReportPdf({
    auctionId: auction.id,
    companyName: auction.company_name || 'Corporate Buyer',
    gstin: auction.gstin?.trim() || 'Not Provided',
    scheduledStart: formatIst(parseUtcTimestamp(auction.scheduled_start)),
    actualEnd: formatIst(parseUtcTimestamp(auction.current_end)),
    auctionType: 'Reverse Auction', currency: 'INR', platformUrl: platform,
    auctionMethod: 'Online', auctionCategory: auction.category || undefined,
  }, outcome, outputFilePath, {
    lots: lots.map(l => ({ lotId: l.id, lotNumber: l.lot_number,
      startPrice: l.start_price, decrement: l.bid_decrement })),
    recentBids: recent.map(b => ({ lotName: b.lotName,
      vendorName: b.vendorName || 'Unknown supplier', amount: b.amount,
      timestamp: parseUtcTimestamp(b.timestamp) })),
    paymentTerms: auction.payment_terms,
    deliveryLocation: auction.delivery_location,
    deliveryTimeline: auction.delivery_timeline,
    complianceRequirements: auction.compliance_requirements,
    specialInstructions: auction.special_instructions,
  });
}
