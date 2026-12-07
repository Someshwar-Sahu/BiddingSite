import {writePdfAtomically} from './pdf-storage.js';
import PDFDocument from 'pdfkit';

export interface VendorCertificateData {
  auctionId: string;
  auctionTitle: string;
  customerOrgName: string;
  vendorId: string;
  vendorCompanyName: string;
  vendorContactPerson?: string;
  vendorEmail: string;
  vendorGstin?: string;
  vendorPan?: string;
  concludedAt: string;
  lots: Array<{
    lotNumber: number;
    productName: string;
    quantity: number;
    uom: string;
    winningL1Bid: number | null;
    hasBids?: boolean;
    /** L1 position is not the same as buyer-confirmed award. */
    isMyWin: boolean;
    myLastBid: number | null;
    status: string;
  }>;
  myBidsHistory: Array<{
    lotNumber: number;
    productName: string;
    amount: number;
    timestamp: string;
  }>;
}

/** Bounded, confidential supplier-specific outcome report.
 * Large auctions omit older history/overflow rows from the DOCUMENT ONLY.
 * The database's complete bid history is never changed here.
 */
export function generateVendorCertificatePdf(data: VendorCertificateData, outputFilePath: string): Promise<string> {
  const doc = new PDFDocument({ size: 'A4', margins: {top: 45,bottom: 65,left: 43,right: 43},
    autoFirstPage: false, bufferPages: true });
  return writePdfAtomically(doc, outputFilePath, () => {
      const pageWidth = 595.28;
      const x = 43, width = pageWidth - x * 2, maxY = 716;
      const maxPages = 8;
      let page = 0, y = 0;
      const money = (v: number | null | undefined) => v == null ? 'N/A' : `INR ${v.toLocaleString('en-IN', {maximumFractionDigits:2})}`;
      const oneLine = (value: unknown, xx: number, yy: number, w: number, size=8, strong=false, color='#26354b') => {
        doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color)
          .text(String(value ?? ''), xx, yy, { width: Math.max(15,w), height:size+4, lineBreak:false, ellipsis:true });
      };
      const nextPage = () => {
        if (page >= maxPages) return false;
        doc.addPage(); page++;
        doc.rect(0,0,pageWidth,74).fill('#0f172a');
        oneLine('NEXTRADE AUCTIONS',x,19,340,17,true,'#e2f1fe');
        oneLine('SUPPLIER PARTICIPATION & TENDER OUTCOME',x,45,470,9,true,'#7dd3fc');
        y=93; return true;
      };
      const space = (height: number, reserve=0) =>
        y + height + reserve <= maxY || (page < maxPages && nextPage() && y + height + reserve <= maxY);
      const section = (name: string) => {
        if (!space(28, 30)) return false;
        doc.rect(x,y,width,21).fill('#edf3f9');
        oneLine(name,x+9,y+5,width-18,10,true,'#162338');y+=29;return true;
      };
      const line = (label:string, value:unknown) => {
        if (!space(19,22)) return false;
        oneLine(label,x+9,y,137,8,true,'#64748b');
        oneLine(value,x+148,y,width-157,8,false,'#0f172a');y+=19;return true;
      };
      const header = (names: string[], widths: number[]) => {
        if (!space(23,28)) return false;
        doc.rect(x,y,width,21).fill('#1e293b');
        let cx=x;
        for(let i=0;i<names.length;i++){oneLine(names[i],cx+5,y+5,widths[i]-10,7.5,true,'#ffffff');cx+=widths[i];}
        y+=21;return true;
      };
      const row = (cells: string[], widths: number[], shaded=false) => {
        if(!space(22,27))return false;
        doc.rect(x,y,width,22).fillAndStroke(shaded?'#f1f5f9':'#ffffff','#e2e8f0');
        let cx=x;
        for(let i=0;i<cells.length;i++){oneLine(cells[i],cx+5,y+6,widths[i]-10,7.5,i===0,'#26354b');cx+=widths[i];}
        y+=22;return true;
      };
      nextPage();
      section('1. Auction & Supplier Identity');
      line('Auction reference',data.auctionId);
      line('Procurement tender',data.auctionTitle);
      line('Corporate buyer',data.customerOrgName);
      line('Supplier company',data.vendorCompanyName);
      line('Contact person',data.vendorContactPerson||'Authorized representative');
      line('Supplier email',data.vendorEmail);
      line('GSTIN / PAN',`${data.vendorGstin || 'N/A'} / ${data.vendorPan || 'N/A'}`);
      const date = Date.parse(data.concludedAt);
      line('Recorded auction end',Number.isFinite(date)
        ? new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(date)+' IST'
        : 'Not recorded');
      const l1count=data.lots.filter(v=>v.isMyWin).length;
      const ownBidCount=data.myBidsHistory.length;
      line('Participation',`${data.lots.length} lots | ${ownBidCount} submitted bids | L1 on ${l1count} lots`);
      line('Award clarification','L1 is a price ranking, not a purchase order or confirmed award.');

      section('2. Lot Summary (Supplier-Confidential)');
      const lotWidths=[38,192,74,78,71,56];
      header(['Lot','Product / specification','Quantity','L1 price','Your best','Position'],lotWidths);
      let includedLots=0;
      for(const lot of data.lots){
        const ownL1 = lot.isMyWin;
        const l1= ownL1 && lot.winningL1Bid!==null ? money(lot.winningL1Bid)
          : lot.hasBids ? 'Redacted' : 'No bids';
        const position=ownL1?'L1*':lot.myLastBid!=null?'Outbid':'No bid';
        const amount = lot.myLastBid!=null ? money(lot.myLastBid) : 'N/A';
        if (!row([String(lot.lotNumber),lot.productName,`${lot.quantity} ${lot.uom}`,l1,amount,position],lotWidths,includedLots%2===1)) break;
        includedLots++;
      }
      if(includedLots<data.lots.length){
        if (space(24)){
          oneLine(`${data.lots.length-includedLots} additional lot rows omitted to keep the PDF within ${maxPages} pages.`,x+3,y+3,width-6,8,true,'#9a3412');y+=24;
        }
      }
      if (includedLots===data.lots.length){
        if(space(22)) {oneLine('*L1 is the lowest current offer, pending buyer approval; rival prices are not published.',x+3,y+5,width-6,7.5,false,'#64748b');y+=22;}
      }

      // More recent entries are more useful for customer dispute resolution and audit.
      const recent=data.myBidsHistory.slice(0,Math.min(data.myBidsHistory.length,10));
      let shown=0;
      if(section('3. Your Recent Bid Submissions')){
        const bidWidths=[169,224,116];
        if(header(['Submission time (IST)','Lot / product','Your bid'],bidWidths)){
          for(const bid of recent){
            const t=Date.parse(bid.timestamp);
            const time=Number.isFinite(t)?new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'short',timeStyle:'short'}).format(t):'Unknown time';
            if(!row([time,`Lot ${bid.lotNumber}: ${bid.productName}`,money(bid.amount)],bidWidths,shown%2===1))break;
            shown++;
          }
          if(!recent.length && space(20)) {oneLine('No bids submitted by this supplier.',x+5,y+4,width-10,9);y+=20;}
        }
      }
      const excluded=data.myBidsHistory.length-shown;
      if(excluded>0 && space(25)) {
        oneLine(`${excluded} older bid entries not printed. Complete bid records remain in the auction database.`,x+3,y+5,width-6,8,true,'#92400e');y+=25;
      }
      if(section('4. Document Status')) {
        line('Nature of document','System-generated supplier participation record, not a signed contract.');
        line('Bid confidentiality','No competing supplier names or individual competing bids are disclosed.');
        line('Final award','Subject to the corporate buyer’s procurement and contract approval.');
      }

      // Always disclose omissions on the last page, even when a huge lot table
      // consumes every available content page (and the bid-log section cannot fit).
      doc.rect(x,729,width,37).fill('#fff7ed');
      oneLine(`PDF length control: ${data.lots.length-includedLots} of ${data.lots.length} lot rows omitted;`,x+7,735,width-14,8,true,'#92400e');
      oneLine(`${data.myBidsHistory.length-shown} of ${data.myBidsHistory.length} individual bids omitted. Originals remain in the database.`,x+7,749,width-14,8,false,'#92400e');
      const buffered=doc.bufferedPageRange();
      for(let i=buffered.start;i<buffered.start+buffered.count;i++){
        doc.switchToPage(i);
        const fy=785;
        doc.moveTo(x,fy).lineTo(x+width,fy).strokeColor('#cbd5e1').stroke();
        oneLine('NexTrade Auctions | Confidential supplier record | System-generated, not digitally signed',x,fy+7,width-92,7,false,'#64748b');
        oneLine(`Page ${i+1} / ${buffered.count}`,x+width-88,fy+7,88,7,true,'#334155');
      }
  });
}
