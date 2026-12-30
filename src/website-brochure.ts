import PDFDocument from 'pdfkit';
import type {Response} from 'express';

export function sendOverview(res:Response){
  res.type('application/pdf').attachment('NexTrade-Auctions-Overview.pdf');
  writeOverview(res);
}

export function writeOverview(output:import('node:stream').Writable){
  const doc=new PDFDocument({size:'A4',margin:0,info:{Title:'NexTrade Auctions | Business auctions',Author:'NexTrade Auctions'}});
  doc.on('error',error=>output.destroy(error));
  doc.pipe(output);
  const navy='#102740',blue='#204ed6',green='#007459',muted='#415875';
  function line(text:string,x:number,y:number,size:number,color=navy,bold=false,width=495){
    doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color).text(text,x,y,{width,lineGap:3});
  }
  doc.rect(0,0,596,216).fill(navy);
  line('NexTrade Auctions',44,36,18,'white',true);
  line('B U S I N E S S   A U C T I O N S',44,87,10,'#89e6d2',true);
  line('Compare offers, lot by lot',44,110,32,'white',true);
  line('Invite bidders, follow price changes and review the leading offer before making a decision.',44,161,13,'#e2edff');
  line('How bidding works',44,246,20,navy,true);
  line('Illustrative bids for a steel lot in INR per unit. The bid step is INR 50.',44,279,11,muted);
  for(const sale of [false,true]){
    const x=sale?306:44,color=sale?green:blue;
    doc.roundedRect(x,311,244,174,10).fill(sale?'#e6f8f1':'#edf3ff');
    line(sale?'SALE  /  FORWARD':'PURCHASE  /  REVERSE',x+15,331,10,color,true,210);
    line(sale?'Highest bid leads':'Lowest bid leads',x+15,359,17,navy,true,210);
    (sale?['1,000','1,050','1,100']:['1,000','950','900']).forEach((bid,i)=>{
      line(bid,x+15+i*81,393,14,color,true,52);
      if(i<2){
        const end=x+81+i*81;
        doc.moveTo(end-18,400).lineTo(end,400).moveTo(end-5,396).lineTo(end,400).lineTo(end-5,404).lineWidth(1.4).stroke(color);
      }
    });
    line(sale?'H1 is INR 1,100. The seller reviews the offer against the reserve.':'L1 is INR 900. The buyer reviews the offer against the reserve.',x+15,429,11,muted,false,210);
  }
  line('From preparation to review',44,523,20,navy,true);
  const steps=[
    ['01   Define the lots','Set quantities, units, commercial terms, reserve prices and bid steps.'],
    ['02   Invite bidders','Share the schedule and requirements with selected participants.'],
    ['03   Follow the bids','Monitor the leading offer or bidder rank under the event visibility rules.'],
    ['04   Review the outcome','Check each lot against its reserve. A leading bid does not confirm an award.']
  ];
  steps.forEach(([title,detail],i)=>{
    line(title,44,568+i*48,12,navy,true);
    line(detail,44,586+i*48,10.5,muted);
  });
  doc.rect(0,786,596,57).fill(navy);
  line('NexTrade Auctions     /     Illustrative examples only',44,807,10,'white');
  doc.end();
}
