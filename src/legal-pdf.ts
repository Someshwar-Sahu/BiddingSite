import PDFDocument from 'pdfkit';
import {drawFinancialBrand} from './billing/financial-branding.js';
import type {findLegalDocument,LegalSection} from './legal-content.js';

type Document=NonNullable<ReturnType<typeof findLegalDocument>>;

export function renderLegalPdf(document:Document,logo?:Buffer):Promise<Buffer> {
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margins:{top:48,bottom:58,left:52,right:52},bufferPages:true,
      info:{Title:document.title,Author:'NexTrade Auctions',Subject:document.version}});
    const chunks:Buffer[]=[];
    doc.on('data',chunk=>chunks.push(Buffer.from(chunk)));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    const left=52,width=doc.page.width-104;
    const logoWidth=drawFinancialBrand(doc,left,45,logo);
    doc.font('Helvetica-Bold').fontSize(15).fillColor('#172033').text('NexTrade Auctions',left+logoWidth,51,{width:width-logoWidth});
    doc.x=left;doc.y=100;
    doc.font('Helvetica-Bold').fontSize(22).fillColor('#172033').text(document.title,{width,lineGap:3});
    if ('audience' in document) doc.moveDown(.3).font('Helvetica').fontSize(11).text(document.audience,{width});
    doc.moveDown(.5).font('Helvetica').fontSize(10).fillColor('#475569').text('Version '+document.version,{width});
    doc.moveDown(.3).font('Helvetica-Bold').text('Draft — pending publication',{width});
    doc.moveDown(1);
    function writeSection(section:LegalSection,number:string,sub=false) {
      const heading=number+' '+section.title;
      doc.font('Helvetica-Bold').fontSize(sub?11:14);
      const remaining=doc.page.height-doc.page.margins.bottom-doc.y;
      if (remaining<doc.heightOfString(heading,{width})+54) doc.addPage();
      doc.fillColor('#172033').text(heading,{width,lineGap:2});
      doc.moveDown(.4).font('Helvetica').fontSize(10.5).fillColor('#172033');
      for(const paragraph of section.paragraphs) {doc.text(paragraph,{width,lineGap:3,paragraphGap:6});}
      for(const link of section.links??[]) doc.fillColor('#1d4ed8').text(link.label+' - '+link.href,{width,link:link.href,lineGap:2,paragraphGap:4});
      for(const [index,child] of (section.subsections??[]).entries()) writeSection(child,number+'.'+(index+1),true);
      doc.moveDown(.55);
    }
    try {
      document.sections.forEach((item,index)=>writeSection('title' in item?item:{title:item[0],paragraphs:[item[1]]},String(index+1)));
      const pages=doc.bufferedPageRange();
      for(let index=pages.start;index<pages.start+pages.count;index++) {
        doc.switchToPage(index);
        const y=doc.page.height-37;
        doc.page.margins.bottom=0;
        doc.font('Helvetica').fontSize(8).fillColor('#475569').text(document.version,left,y,{width:width-90,lineBreak:false});
        doc.text('Page '+(index+1)+' of '+pages.count,left+width-85,y,{width:85,align:'right',lineBreak:false});
      }
      doc.end();
    } catch(error) {doc.destroy();reject(error);}
  });
}
