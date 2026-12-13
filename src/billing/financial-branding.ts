import {validateBillingLogo} from './logo.js';

export async function printableFinancialLogo(logo?:Buffer) {
  if (!logo) return undefined;
  try { return (await validateBillingLogo(logo.toString('base64'))).png; }
  catch { return undefined; }
}

/** Draw the frozen asset, or the same NTA badge used by the portal. */
export function drawFinancialBrand(doc:PDFKit.PDFDocument,left:number,top:number,logo?:Buffer):number {
  if (logo) {
    doc.image(logo,left,top,{fit:[90,42]});
    return 103;
  }
  doc.roundedRect(left,top+1,39,27,6).fill('#2563eb');
  doc.font('Helvetica-Bold').fontSize(11).fillColor('white')
    .text('NTA',left,top+8,{width:39,align:'center',lineGap:1});
  return 51;
}
