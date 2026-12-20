import PDFDocument from 'pdfkit';
import {drawFinancialBrand,printableFinancialLogo} from './financial-branding.js';

export const confirmationDate=(value:string|number)=>new Intl.DateTimeFormat('en-IN',{
  timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short',
}).format(new Date(value))+' IST';

export async function renderConfirmation(input:{
  reference:string;title:string;issuer?:string;logo?:Buffer;
  fields:readonly (readonly [string,string])[];notes:readonly string[];
}) {
  const logo=await printableFinancialLogo(input.logo);
  const doc=new PDFDocument({size:'A4',margin:44,info:{Title:input.title}});
  const chunks:Buffer[]=[];
  const rendered=new Promise<Buffer>((resolve,reject)=>{
    doc.on('data',(chunk:Buffer)=>chunks.push(chunk));
    doc.once('error',reject);
    doc.once('end',()=>resolve(Buffer.concat(chunks)));
  });
  const offset=drawFinancialBrand(doc,44,44,logo);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#182c47').text(input.issuer||'NexTrade Auctions',44+offset,44);
  doc.font('Helvetica-Bold').fontSize(18).text(input.title,44,Math.max(108,doc.y+18));
  doc.font('Helvetica').fontSize(10).text(input.reference).moveDown();
  for (const [label,value] of input.fields) {
    doc.font('Helvetica-Bold').text(label);
    doc.font('Helvetica').text(value).moveDown(.5);
  }
  for (const note of input.notes) doc.moveDown(.5).fontSize(9).text(note,{lineGap:3});
  doc.end();
  return rendered;
}
