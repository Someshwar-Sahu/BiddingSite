import PDFDocument from 'pdfkit';
import {drawFinancialBrand,printableFinancialLogo} from './financial-branding.js';
import {formatPaise} from './money.js';
import type {readQuotationDocument} from './quotations.js';
import type {refundDocument} from './refunds.js';

const ist=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const money=(value:number)=>'INR '+formatPaise(value).slice(1);

export async function renderRefundDocument(data:ReturnType<typeof refundDocument>,source:ReturnType<typeof readQuotationDocument>) {
  const {row,event,funding}=data,{issuer,customer}=source.snapshot;
  const paid=event.status==='completed';
  const title=paid?'Refund Receipt':event.status==='requested'?'Refund Request Acknowledgment':
    event.status==='approved'?'Refund Approval Statement':'Refund Status Statement';
  const reference=(paid?'NTA-RFR-':'NTA-RFS-')+(row.refund_reference?.slice('NTA-RF-'.length)??row.id.toUpperCase())+'-'+event.id;
  const logo=await printableFinancialLogo(source.logo);
  const doc=new PDFDocument({size:'A4',margin:42,bufferPages:true,info:{Title:title+' '+reference}});
  const chunks:Buffer[]=[];
  const output=new Promise<Buffer>((resolve,reject)=>{
    doc.on('data',(chunk:Buffer)=>chunks.push(chunk));
    doc.once('end',()=>resolve(Buffer.concat(chunks)));
    doc.once('error',reject);
  });
  const offset=drawFinancialBrand(doc,42,42,logo);
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#182c47').text(issuer.brand,42+offset,42);
  doc.font('Helvetica').fontSize(10).text([issuer.legalName,issuer.email,issuer.phone].filter(Boolean).join(' | '));
  doc.moveDown(2).font('Helvetica-Bold').fontSize(16).text(title,42,Math.max(doc.y,110));
  doc.moveDown(.4).fontSize(10).text(paid?'COMPLETED - OUTGOING TRANSFER RECORDED':event.status.toUpperCase()+' - REFUND NOT CONFIRMED');
  doc.moveDown().font('Helvetica').fillColor('#172033');
  const left=42,width=doc.page.width-84;
  const footerAddress=(issuer.address??'').replace(/\s+/g,' ').trim();
  const footerHeight=doc.fontSize(8).heightOfString(footerAddress,{width})+42;
  doc.fontSize(10);
  function room(height:number) {
    if (doc.y+height<=doc.page.height-footerHeight-12) return;
    doc.addPage();
    doc.font('Helvetica-Bold').fontSize(11).text(title+' | '+row.reference,left,42,{width});
    doc.moveDown(.45).font('Helvetica').fontSize(10);
  }
  const field=(label:string,value:string,isMoney=false)=>{
    const labelWidth=176;
    const height=Math.max(doc.heightOfString(label,{width:labelWidth-12}),doc.heightOfString(value,{width:width-labelWidth-12}))+12;
    room(height);
    const top=doc.y;
    doc.rect(left,top,width,height).lineWidth(.5).strokeColor('#8392a3').stroke();
    doc.moveTo(left+labelWidth,top).lineTo(left+labelWidth,top+height).stroke();
    doc.text(label,left+6,top+6,{width:labelWidth-12});
    doc.text(value,left+labelWidth+6,top+6,{width:width-labelWidth-12,align:isMoney?'right':'left'});
    doc.x=left;doc.y=top+height;
  };
  field('Document reference',reference);
  field('Refund reference',row.refund_reference??row.id);
  field('Customer',customer.legalName);
  if (customer.address) field('Customer billing address',customer.address);
  field('Quotation',row.reference+' | Version '+row.quote_revision);
  field('Original funding',row.issue_id?'Auction token '+row.ordinal:row.auction_id??'Auction service');
  for (const item of funding) field('Source payment receipt',item.receipt);
  field('Requested',ist.format(row.requested_at)+' IST');
  field(paid?'Cash refunded':'Eligible cash',money(row.cash_paise),true);
  field('Original verified TDS (excluded from cash refund)',money(row.tds_paise),true);
  if (paid) {
    field('Outgoing bank reference',event.bank_reference!);
    field('Transfer date',event.transfer_date!+' (IST)');
    field('Completion recorded',ist.format(event.occurred_at)+' IST');
  }
  doc.moveDown();
  room(doc.heightOfString(event.reason,{width,lineGap:3})+48);
  doc.text(event.reason,left,doc.y,{width,lineGap:3});
  doc.moveDown().fontSize(9).text('GST is not charged because the service provider is not registered for GST. This document is not a GST tax invoice.',{width});
  if (paid) doc.text([issuer.signatory||issuer.legalName,issuer.designation].filter(Boolean).join(' | '));
  const pages=doc.bufferedPageRange();
  for (let index=0;index<pages.count;index++) {
    doc.switchToPage(pages.start+index);
    doc.page.margins.bottom=0;
    const top=doc.page.height-footerHeight;
    doc.moveTo(42,top).lineTo(42+width,top).lineWidth(.5).strokeColor('#8392a3').stroke();
    doc.fontSize(8).text(footerAddress,42,top+6,{width});
    doc.text([issuer.email,issuer.phone].filter(Boolean).join(' | '),42,doc.y+2,{width});
    doc.text(title+' | Page '+(index+1)+' of '+pages.count,42,doc.y+2,{width,align:'right'});
  }
  doc.end();
  return {reference,pdf:await output};
}
