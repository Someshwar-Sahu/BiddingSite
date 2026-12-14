import {deflateRawSync} from 'node:zlib';

export const accountingColumns=['Company ID','Company','Quotation','Revision','Recorded date (IST)','Entry','Status','Amount (INR)'];
export type AccountingRow=[companyId:string,company:string,quotation:string,revision:number,date:string,entry:string,status:string,paise:number];

const escape=(value:string)=>value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const prefix='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const sheetNs='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationNs='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRelations='http://schemas.openxmlformats.org/package/2006/relationships';
const textCell=(value:string,style=0)=>`<c t="inlineStr" s="${style}"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
const numericCell=(value:string|number,style=0)=>`<c s="${style}"><v>${value}</v></c>`;
export function accountingRupees(value:number) {
  const paise=BigInt(value);
  return String(paise/100n)+'.'+String(paise%100n).padStart(2,'0');
}

const crcTable=Array.from({length:256},(_,index)=>{
  let crc=index;
  for(let bit=0;bit<8;bit++) crc=(crc&1?0xedb88320:0)^(crc>>>1);
  return crc;
});

// An XLSX is a ZIP of a small fixed set of Open XML parts. All part names are internal constants.
function zip(parts:Record<string,string>) {
  const body:Buffer[]=[],directory:Buffer[]=[];
  let offset=0;
  for (const [name,xml] of Object.entries(parts)) {
    const filename=Buffer.from(name),data=Buffer.from(prefix+xml),compressed=deflateRawSync(data);
    let crc=0xffffffff;
    for (const byte of data) crc=crcTable[(crc^byte)&255]^(crc>>>8);
    crc=(crc^0xffffffff)>>>0;
    const local=Buffer.alloc(30),entry=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);local.writeUInt16LE(33,12);
    local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(filename.length,26);
    entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);
    local.copy(entry,6,4,28);entry.writeUInt32LE(offset,42);
    body.push(local,filename,compressed);directory.push(entry,filename);
    offset+=local.length+filename.length+compressed.length;
  }
  const end=Buffer.alloc(22),entries=Object.keys(parts).length;
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries,8);end.writeUInt16LE(entries,10);
  end.writeUInt32LE(directory.reduce((size,part)=>size+part.length,0),12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...body,...directory,end]);
}

export function renderAccountingWorkbook(rows:Iterable<AccountingRow>) {
  const sheet=[`<row r="1">${accountingColumns.map(value=>textCell(value,1)).join('')}</row>`];
  for (const [id,company,quote,revision,date,kind,status,paise] of rows) {
    if (sheet.length>=1_048_576) throw new RangeError('The workbook exceeds the Excel worksheet row limit. Narrow the date or company filter.');
    const serial=Date.parse(date+'T00:00:00Z')/86_400_000+25_569;
    const exact=accountingRupees(paise);
    const amount=Math.abs(paise)<=999_999_999_999_999?numericCell(exact,3):textCell(exact);
    sheet.push(`<row r="${sheet.length+1}">${textCell(id)+textCell(company)+textCell(quote)+numericCell(revision)+
      (Number.isInteger(serial)&&serial>=61?numericCell(serial,2):textCell(date))+textCell(kind)+textCell(status)+amount}</row>`);
  }
  const relationship=(id:string,type:string,target:string)=>`<Relationship Id="${id}" Type="${relationNs}/${type}" Target="${target}"/>`;
  return zip({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':`<Relationships xmlns="${packageRelations}">${relationship('rId1','officeDocument','xl/workbook.xml')}</Relationships>`,
    'xl/workbook.xml':`<workbook xmlns="${sheetNs}" xmlns:r="${relationNs}"><sheets><sheet name="Accounting" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${packageRelations}">${relationship('rId1','worksheet','worksheets/sheet1.xml')}${relationship('rId2','styles','styles.xml')}</Relationships>`,
    'xl/styles.xml':`<styleSheet xmlns="${sheetNs}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="&quot;INR&quot; #,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml':`<worksheet xmlns="${sheetNs}"><dimension ref="A1:H${sheet.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${[25,38,26,12,24,24,24,24].map((width,index)=>`<col min="${index+1}" max="${index+1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${sheet.join('')}</sheetData><autoFilter ref="A1:H${sheet.length}"/></worksheet>`,
  });
}
