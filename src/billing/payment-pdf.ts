import PDFDocument from 'pdfkit';
import {drawFinancialBrand,printableFinancialLogo} from './financial-branding.js';
import {formatPaise} from './money.js';
import {PaymentError,type paymentDocument} from './payments.js';
import type {readQuotationDocument} from './quotations.js';

const navy='#182c47',ink='#172033',border='#8392a3';
const instant=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const day=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium'});
const date=(value:number)=>instant.format(value)+' IST';
const money=(paise:number)=>'INR '+formatPaise(paise).slice(1);

export async function renderPaymentDocument(data:ReturnType<typeof paymentDocument>,
  source:ReturnType<typeof readQuotationDocument>,kind:'receipt'|'acknowledgment') {
  const {claim,quote,decision,credit,reversal,acknowledgment}=data;
  const {issuer,customer}=source.snapshot;
  const receipt=kind==='receipt';
  if (receipt&&(!decision||decision.status!=='verified'||!credit)) throw new PaymentError('Verified receipt unavailable.',404);
  const reference=receipt?decision!.receipt_number!:(acknowledgment??'NTA-ACK-'+claim.id.toUpperCase());
  const title=receipt?'Verified Payment Receipt':'Payment Submission Acknowledgment';
  const logo=await printableFinancialLogo(source.logo);
  const doc=new PDFDocument({size:'A4',margins:{top:36,left:38,right:38,bottom:48},bufferPages:true,info:{Title:title+' '+reference}});
  const chunks:Buffer[]=[];
  const output=new Promise<Buffer>((resolve,reject)=>{
    doc.on('data',(chunk:Buffer)=>chunks.push(chunk));
    doc.once('end',()=>resolve(Buffer.concat(chunks)));
    doc.once('error',reject);
  });
  const left=38,width=519;
  const style=(bold=false,size=10)=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(ink);
  const height=(value:string,w=width,bold=false,size=10)=>style(bold,size).heightOfString(value,{width:w,lineGap:2});
  const put=(value:string,x:number,y:number,w=width,bold=false,size=10,align:'left'|'right'='left')=>
    style(bold,size).text(value,x,y,{width:w,lineGap:2,align});
  const address=(issuer.address??'').replace(/\s+/g,' ').trim();
  const footerHeight=height(address,width,false,8)+31;
  let y=36;
  function room(needed:number) {
    if (y+needed<=doc.page.height-footerHeight-20) return;
    doc.addPage();
    put(title+' | '+quote.reference,left,36,width,true,11);
    y=60;
  }
  function paragraph(value:string,bold=false,size=10) {
    if (!value) return;
    const h=height(value,width,bold,size);
    room(h);
    put(value,left,y,width,bold,size);
    y+=h+3;
  }
  function row(label:string,value:string,bold=false,amount=false) {
    const labelWidth=180;
    const h=Math.max(height(label,labelWidth-12,bold),height(value,width-labelWidth-12,bold))+10;
    room(h);
    if (bold) doc.rect(left,y,width,h).fill('#ecf0f4');
    doc.rect(left,y,width,h).lineWidth(.5).strokeColor(border).stroke();
    doc.moveTo(left+labelWidth,y).lineTo(left+labelWidth,y+h).stroke();
    put(label,left+6,y+5,labelWidth-12,bold);
    put(value,left+labelWidth+6,y+5,width-labelWidth-12,bold,10,amount?'right':'left');
    y+=h;
  }
  try {
    const offset=drawFinancialBrand(doc,left,y,logo);
    for (const [value,bold,size] of [[issuer.brand,true,18],[issuer.legalName,false,10],[issuer.constitution,false,10],
      [[issuer.email,issuer.phone].filter(Boolean).join(' | '),false,9]] as const) {
      if (!value) continue;
      put(value,left+offset,y,width-offset,bold,size);
      y+=height(value,width-offset,bold,size)+1;
    }
    doc.moveTo(left,y+6).lineTo(left+width,y+6).lineWidth(.65).strokeColor(navy).stroke();
    y+=16;
    paragraph(title,true,15);
    paragraph(receipt?(reversal?'REVERSED - ORIGINAL RECEIPT RETAINED':decision!.remaining?'VERIFIED - PARTIAL SETTLEMENT':'VERIFIED - SETTLED')
      :'SUBMITTED FOR VERIFICATION - PAYMENT NOT CONFIRMED',true,10);
    paragraph(customer.legalName,true,12);
    paragraph(customer.address);
    if (customer.gstin) paragraph('GSTIN: '+customer.gstin,false,9);
    y+=5;
    row('Document reference',reference);
    row('Quotation',quote.reference+' | Version '+quote.revision);
    row('Service',quote.quantity?'Advance purchase of reverse auction service entitlements':
      ['Reverse auction platform and hosting',source.snapshot.procurementReference].filter(Boolean).join(' | '));
    row('Transfer reference',receipt?credit!.bank_reference:claim.reference);
    row('Transfer date',day.format(new Date((receipt?decision!.verified_date:claim.transfer_date)+'T12:00:00Z')));
    row('Submitted',date(claim.submitted_at));
    if (receipt) {
      row('Verified',date(decision!.decided_at));
      row('Verified cash received',money(credit!.amount_paise),true,true);
      row('Cash allocated to quotation',money(decision!.cash_applied),false,true);
      row('Verified TDS (all allocated)',money(decision!.tds_applied),false,true);
      row('Total allocated to quotation',money(decision!.cash_applied+decision!.tds_applied),false,true);
      if (decision!.excess) row('Excess cash to reconcile',money(decision!.excess),false,true);
      row('Outstanding at verification',money(decision!.remaining),true,true);
    } else row('Amount reported by payer',money(claim.reported_paise),true,true);
    if (reversal&&receipt) {
      y+=9;
      paragraph('Reversed on '+date(reversal.reversed_at)+'. See the current payment record.',true,9);
    }
    y+=9;
    paragraph('GST is not charged because the service provider is not registered for GST. This document is not a GST tax invoice.',false,9);
    if (receipt) paragraph('For '+issuer.brand,false,9);
    if (receipt) paragraph([issuer.signatory||issuer.legalName,issuer.designation].filter(Boolean).join(' | '),true,9);
    const pages=doc.bufferedPageRange();
    for (let i=0;i<pages.count;i++) {
      doc.switchToPage(pages.start+i);
      const top=doc.page.height-footerHeight-10;
      doc.page.margins.bottom=0;
      doc.moveTo(left,top).lineTo(left+width,top).lineWidth(.5).strokeColor(border).stroke();
      if (i===pages.count-1&&address) put(address,left,top+5,width,false,8);
      put(quote.reference+' | '+title+' | Page '+(i+1)+' of '+pages.count,left,doc.page.height-26,width,false,8);
    }
    doc.end();
  } catch (error) {
    doc.destroy();
    throw error;
  }
  return {reference,pdf:await output};
}
