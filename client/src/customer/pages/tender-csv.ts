import type { AuctionType, Lot } from '../../types/procurement';

function fields(line: string, row: number, columns:string[]): string[] {
  const result: string[] = [];
  const field = /\s*(?:"((?:[^"]|"")*)"\s*|([^",]*))(?=,|$)/y;
  let offset = 0;
  do {
    field.lastIndex = offset;
    const match = field.exec(line);
    if (!match) throw new Error(`CSV row ${row}, ${columns[result.length] ?? 'extra column'}: invalid quoting.`);
    result.push((match[1]?.replace(/""/g, '"') ?? match[2]).trim());
    offset = field.lastIndex + 1;
  } while (offset <= line.length);
  if (result.length !== columns.length) {
    const label = columns[result.length] ?? 'extra column';
    throw new Error(`CSV row ${row}, ${label}: expected five columns.`);
  }
  return result;
}

function positive(value: string, row: number, column: string): number {
  const number = Number(value);
  if (!/^[+\-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-]?\d+)?$/i.test(value) || !Number.isFinite(number) || number <= 0) {
    throw new Error(`CSV row ${row}, ${column}: enter a finite number greater than zero.`);
  }
  return number;
}

export function parseTenderCsv(text: string, type:AuctionType='reverse'): Lot[] {
  const columns = ['Product Name','Quantity','UOM','Reserve Price',type==='forward'?'Bid Increment':'Bid Decrement'];
  const lots: Lot[] = [];
  let header = false;
  for (const [index, line] of text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).entries()) {
    if (!line.trim()) continue;
    const row = index + 1;
    const values = fields(line, row, columns);
    if (!header) {
      if (values.some((v,i)=>v.toLowerCase()!==columns[i].toLowerCase() &&
          !(i===4 && v.toLowerCase()==='bid step')))
        throw new Error(`CSV row ${row}: use the ${type==='forward'?'Sale':'Purchase'} template with ${columns[4]}.`);
      header = true;
      continue;
    }
    const [name, quantity, uom, reserve, decrement] = values;
    if (!name) throw new Error(`CSV row ${row}, Product Name: enter a product description.`);
    lots.push({product_name:name, quantity:positive(quantity,row,columns[1]), uom:uom || 'Nos',
      reserve_price:positive(reserve,row,columns[3]), bid_decrement:positive(decrement,row,columns[4])});
  }
  if (!lots.length) throw new Error('CSV contains no lot rows. Add a row below the header.');
  return lots;
}
