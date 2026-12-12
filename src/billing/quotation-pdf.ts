import PDFDocument from 'pdfkit';
import {formatPaise} from './money.js';
import {validateBillingLogo} from './logo.js';
import type {readQuotationDocument} from './quotations.js';

const small=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve',
  'thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
const tens=['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
function pair(n:number) {
  return n<20?small[n]:tens[Math.floor(n/10)]+(n%10?' '+small[n%10]:'');
}
export function quotationAmountInWords(paise:number) {
  let rupees=BigInt(paise)/100n;
  const units=Number(rupees%1000n);
  rupees/=1000n;
  const parts:string[]=[];
  if (units) parts.push((units>=100?small[Math.floor(units/100)]+' hundred'+(units%100?' ':''):'')+(units%100?pair(units%100):''));
  for (const scale of ['thousand','lakh','crore','arab','kharab','neel']) {
    if (!rupees) break;
    const group=Number(rupees%100n);
    if (group) parts.unshift(pair(group)+' '+scale);
    rupees/=100n;
  }
  const fraction=Number(BigInt(paise)%100n);
  return 'INR '+(parts.join(' ')||'zero')+(fraction?' and '+pair(fraction)+(fraction===1?' paisa':' paise'):'')+' only';
}

const ist=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
const date=(value:number|string)=>ist.format(new Date(value))+' IST';
const statusNames:Record<string,string>={draft:'DRAFT — PENDING ACCEPTANCE',issued:'ISSUED — PENDING ACCEPTANCE',accepted:'ACCEPTED',
  expired:'EXPIRED — PAYMENT UNAVAILABLE',superseded:'SUPERSEDED — PAYMENT UNAVAILABLE',cancelled:'CANCELLED — PAYMENT UNAVAILABLE'};
const navy='#182c47',ink='#172033',muted='#46556a',rule='#8392a3',shade='#ecf0f4';
const gst='GST is not charged because the service provider is not registered for GST.';
const left=38,width=519,padding=5;
const address=(value:string)=>value.replace(/\s+/g,' ').trim();
type Alignment='left'|'center'|'right';

export async function renderQuotation(data:ReturnType<typeof readQuotationDocument>):Promise<Buffer> {
  const {row,version,status,snapshot,logo}=data;
  const {issuer,customer}=snapshot;
  const printableLogo=logo
    ? await validateBillingLogo(logo.toString('base64')).then(image=>image.png).catch(()=>undefined)
    : undefined;
  const reference=`${row.reference} v${version.revision}`;
  const isPurchase=row.token_quantity!==null;
  const quantity=row.token_quantity??1;
  const unit=formatPaise(version.fee_paise).slice(1);
  const totalPaise=version.fee_paise*quantity;
  const total=formatPaise(totalPaise).slice(1);
  const doc=new PDFDocument({size:'A4',margins:{top:36,left,right:left,bottom:0},bufferPages:true,
    info:{Title:`${reference} - Service Quotation`,Author:issuer.brand}});
  const buffers:Buffer[]=[];
  const result=new Promise<Buffer>((resolve,reject)=>{
    doc.on('data',(part:Buffer)=>buffers.push(part));
    doc.once('end',()=>resolve(Buffer.concat(buffers)));
    doc.once('error',reject);
  });
  const style=(bold=false,size=9,color=ink)=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color);
  const height=(value:string,w:number,bold=false,size=9)=>style(bold,size).heightOfString(value,{width:w,lineGap:1});
  const put=(value:string,x:number,y:number,w:number,bold=false,size=9,align:Alignment='left',color=ink)=>
    style(bold,size,color).text(value,x,y,{width:w,lineGap:1,align});
  const line=(x:number,y:number,length:number)=>doc.moveTo(x,y).lineTo(x+length,y).lineWidth(.55).strokeColor(rule).stroke();
  const correspondence=address(issuer.address||'');
  const footerHeight=height(correspondence,width,false,8)+35;
  const limit=doc.page.height-footerHeight-24;
  let y=36;
  const ensure=(needed:number)=>{
    if (y+needed<=limit) return false;
    doc.addPage();
    put(issuer.brand,left,36,280,true,11,'left',navy);
    put(`Service Quotation | ${reference} | Continued`,left+260,37,width-260,false,9,'right',muted);
    line(left,53,width);
    y=64;
    return true;
  };
  const rowHeight=(cells:string[],columns:number[],bold=false)=>Math.max(...cells.map((cell,i)=>height(cell,columns[i]-2*padding,bold)))+7;
  const tableRow=(cells:string[],columns:number[],options:{bold?:boolean;fill?:string;align?:Alignment[]}={})=>{
    const h=rowHeight(cells,columns,options.bold);
    let x=left;
    for (const [i,w] of columns.entries()) {
      if (options.fill) doc.rect(x,y,w,h).fill(options.fill);
      doc.rect(x,y,w,h).lineWidth(.45).strokeColor(rule).stroke();
      put(cells[i],x+padding,y+3,w-2*padding,options.bold,9,options.align?.[i]);
      x+=w;
    }
    y+=h;
  };
  const section=(label:string)=>{
    put(label,left,y,width,true,10,'left',navy);
    y+=16;
  };
  const detailTable=(title:string,entries:string[][])=>{
    const columns=[111,width-111],header=['Particular','Applicable Condition'];
    const opening=()=>{section(title);tableRow(header,columns,{bold:true,fill:shade});};
    ensure(16+rowHeight(header,columns,true)+rowHeight(entries[0],columns));
    opening();
    for (const [label,condition] of entries) {
      // Prefer whole conditions. Split only if a single condition cannot fit a continuation page.
      let remaining=condition;
      let caption=label;
      do {
        let length=remaining.length;
        while (length>1&&rowHeight([caption,remaining.slice(0,length)],columns)>limit-105) {
          const space=remaining.lastIndexOf(' ',Math.floor(length*.85));
          length=space>0?space:Math.floor(length*.85);
        }
        const values=[caption,remaining.slice(0,length)];
        if (ensure(rowHeight(values,columns))) opening();
        tableRow(values,columns);
        remaining=remaining.slice(length).trimStart();
        caption=label+' (cont.)';
      } while (remaining);
    }
    y+=8;
  };

  try {
    const offset=printableLogo?103:51;
    if (printableLogo) doc.image(printableLogo,left,y,{fit:[90,42]});
    else {
      doc.roundedRect(left,y+1,39,27,6).fill('#2563eb');
      put('NTA',left,y+8,39,true,11,'center','white');
    }
    const letterhead=[
      [issuer.brand,true,19],
      [[issuer.legalName,issuer.constitution].filter(Boolean).join(' | '),false,10],
      ['Reverse Auction Platform & Hosting Services',false,9],
      [[issuer.email,issuer.phone].filter(Boolean).join(' | '),false,9],
    ] as const;
    for (const [value,bold,size] of letterhead) {
      if (!value) continue;
      put(value,left+offset,y,width-offset,bold,size,'left',navy);
      y+=height(value,width-offset,bold,size);
    }
    y+=8;line(left,y,width);y+=8;
    put('Service Quotation',left,y,width,true,15,'left',navy);y+=23;

    const addressLines=(customer.address||'').split(/\r?\n/).map(address).filter(Boolean);
    const contactDetails=[customer.email&&'Email: '+customer.email,customer.phone&&'Tel: '+customer.phone].filter(Boolean).join(' | ');
    const billTo=[
      {value:customer.legalName,bold:true,size:11},
      {value:addressLines.join(addressLines.length<=3?'\n':', '),bold:false,size:9},
      {value:customer.gstin&&'GSTIN: '+customer.gstin,bold:false,size:9},
      {value:customer.contact&&'Contact: '+customer.contact,bold:false,size:9},
      {value:contactDetails,bold:false,size:9},
    ].filter(item=>item.value);
    const metadata=[
      ['Quotation',row.reference??''],['Version',String(version.revision)],
      [version.issued_at===null?'Prepared':'Issued',date(version.issued_at??version.created_at)],
      ['Valid until',version.expires_at===null?'Set on issue':date(version.expires_at)],
      ['Status',statusNames[status]??status.toUpperCase()],
    ];
    if (version.accepted_at) metadata.push(['Accepted',date(version.accepted_at)]);
    const metaX=left+width-222;
    const leftW=width-235;
    const billHeight=15+billTo.reduce((sum,item)=>sum+height(item.value,leftW,item.bold,item.size)+2,0);
    const metaHeight=10+metadata.reduce((sum,[label,value])=>sum+Math.max(height(label,51,true),height(value,149))+2,0);
    ensure(Math.max(billHeight,metaHeight));
    const top=y;
    put('Bill to',left,top,leftW,true,10,'left',navy);
    let cursor=top+15;
    for (const {value,bold,size} of billTo) {
      put(value,left,cursor,leftW,bold,size);
      cursor+=height(value,leftW,bold,size)+2;
    }
    doc.rect(metaX,top,222,metaHeight).lineWidth(.55).strokeColor(rule).stroke();
    cursor=top+5;
    for (const [label,value] of metadata) {
      put(label,metaX+6,cursor,51,true);
      put(value,metaX+61,cursor,155);
      cursor+=Math.max(height(label,51,true),height(value,149))+2;
    }
    y=top+Math.max(billHeight,metaHeight)+8;
    const subject=isPurchase?'Subject: Advance purchase of reverse auction service entitlements':
      [snapshot.procurementReference&&'Procurement reference: '+snapshot.procurementReference,snapshot.title&&'Subject: '+snapshot.title].filter(Boolean).join('\n');
    if (subject) {
      const subjectHeight=height(subject,width,true);
      ensure(subjectHeight);
      put(subject,left,y,width,true);
      y+=subjectHeight+8;
    }

    const columns=[46,177,40,66,95,95];
    const headings=['Sr. No.','Description','Qty.','UOM','Unit Price (INR)','Total (INR)'];
    const item=['1',isPurchase?'Advance Purchase of Reverse Auction Service Entitlements':'Reverse Auction Platform & Hosting Service Fee',
      new Intl.NumberFormat('en-IN').format(quantity),isPurchase?'Auction Token':'Auction',unit,total];
    const totalsColumns=[width-columns[5],columns[5]];
    const totals=[['Subtotal (INR)',total],['GST not charged',''],['Grand total (INR)',total]];
    const words='Amount in words: '+quotationAmountInWords(totalPaise);
    ensure(rowHeight(headings,columns,true)+rowHeight(item,columns)+rowHeight(totals[0],totalsColumns)+
      rowHeight(totals[1],totalsColumns)+rowHeight(totals[2],totalsColumns,true)+rowHeight([words],[width],true));
    const alignment:Alignment[]=['center','left','center','center','right','right'];
    tableRow(headings,columns,{bold:true,fill:shade,align:alignment});
    tableRow(item,columns,{align:alignment});
    tableRow(totals[0],totalsColumns,{align:['right','right']});
    tableRow(totals[1],totalsColumns,{align:['right','right']});
    tableRow(totals[2],totalsColumns,{bold:true,fill:shade,align:['right','right']});
    tableRow([words],[width],{bold:true});
    y+=8;

    const termsHeader='Terms & Conditions | '+snapshot.termsVersion;
    const validity=version.expires_at===null?'The acceptance deadline will be stated when issued.':'Accept by '+date(version.expires_at)+'.';
    const terms=[['Service scope',snapshot.terms[0]],['Validity',validity],['Taxes',gst],['Payment',snapshot.terms[1]],
      [isPurchase?'Entitlement conditions':'Cancellation / rescheduling',
        (isPurchase?'':`Cancellation cutoff: ${snapshot.cutoff} minutes before the approved start. `)+snapshot.terms[2]],
      ['Other conditions',snapshot.terms.slice(3).join('\n')]];
    detailTable(termsHeader,terms);
    const preparedBy='Prepared by: '+(issuer.signatory||snapshot.preparedBy||issuer.legalName);
    const closing=['Thanks and regards,',[preparedBy,issuer.designation,issuer.brand].filter(Boolean).join(' | '),
      [issuer.email,issuer.phone].filter(Boolean).join(' | ')].filter(Boolean);
    const closingHeight=closing.reduce((sum,value,index)=>sum+height(value,width,index===1)+1,0);
    if (snapshot.bank) {
      const bank=snapshot.bank;
      const columns=[95,165,74,185];
      const entries=[['Beneficiary',bank.holder,'Bank',bank.bankName],['Account number',bank.accountNumber,'IFSC',bank.ifsc]];
      if (bank.branch) entries.push(['Branch',bank.branch,'','']);
      ensure(16+entries.reduce((sum,row)=>sum+rowHeight(row,columns),0)+7+closingHeight);
      section('Accepted bank instructions');
      entries.forEach(entry=>tableRow(entry,columns));
      y+=7;
    }
    ensure(closingHeight);
    for (const [index,value] of closing.entries()) {
      put(value,left,y,width,index===1);
      y+=height(value,width,index===1)+1;
    }
    const pages=doc.bufferedPageRange();
    for (let index=0;index<pages.count;index++) {
      doc.switchToPage(pages.start+index);
      const footer=doc.page.height-footerHeight-12;
      line(left,footer,width);
      // Correspondence address appears once, on the closing page.
      if (index===pages.count-1&&correspondence) put(correspondence,left,footer+5,width,false,8,'left',muted);
      put(`${reference}  |  Service quotation  |  Page ${index+1} of ${pages.count}`,
        left,doc.page.height-27,width,false,8,'left',muted);
    }
    doc.end();
  } catch (error) {
    doc.destroy();
    throw error;
  }
  return result;
}
