import { auctionNumber } from './auction-validation.js';
import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';
import { tenderSchedule, TenderWorkflowError } from './tender-specifications.js';

const lotFields={quantity:'Quantity',reserve_price:'Reserve price',bid_decrement:'Bid decrement'} as const;
const termsFields={delivery_location:'Delivery location',special_instructions:'Special instructions'} as const;
type Value=string|number|null;
type Change={key:string;label:string;before:Value;proposed:Value;kind?:'time'|'minutes'|'money'};
export type Snapshot={changes:Change[];baseline:string};
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const present=(value:unknown)=>value!==undefined && value!==null;
const positive = (value: unknown) => auctionNumber(value) > 0;

export function amendmentPlan(db:Database.Database,auction:any,type:string,details:any) {
  if (!details || typeof details!=='object' || Array.isArray(details)) throw new TenderWorkflowError('Provide valid amendment details.');
  if ('auction_type' in details) throw new TenderWorkflowError('Auction type is locked.',409);
  const sale=auction.auction_type==='forward';
  const changes:Change[]=[];
  const dependencies:Value[]=[];
  const add=(key:string,label:string,before:Value,proposed:Value,kind?:Change['kind'])=>changes.push({key,label,before,proposed,kind});
  const hasSchedule=(type==='reschedule'||type==='comprehensive') &&
    (present(details.new_scheduled_start)||present(details.duration_minutes));
  const lotUpdates:{id:string;quantity:number|null;reserve_price:number|null;bid_decrement:number|null}[]=[];
  const terms:Record<string,string>={};
  const originalSchedule=tenderSchedule(auction.scheduled_start,auction.duration_minutes,true);
  const schedule=hasSchedule?tenderSchedule(details.new_scheduled_start??auction.scheduled_start,
    details.duration_minutes??auction.duration_minutes,!present(details.new_scheduled_start)):null;
  if (hasSchedule) {
    if (!schedule) throw new TenderWorkflowError('Enter a valid proposed start and positive duration.');
    // Dates are compared separately from formatting, including legacy SQLite timestamps.
    add('start','Scheduled start',originalSchedule?.start.toISOString()??auction.scheduled_start,schedule.start.toISOString(),'time');
    add('duration','Duration',auction.duration_minutes,schedule.minutes,'minutes');
    add('end','Expected end',auction.scheduled_end,schedule.end.toISOString(),'time');
  }
  if (type==='quantity_ceiling'||type==='comprehensive') {
    if (present(details.lots) && !Array.isArray(details.lots)) throw new TenderWorkflowError('Provide a valid list of lot changes.');
    const seen=new Set();
    for (const submitted of details.lots??[]) {
      if (submitted?.bid_decrement !== undefined && (sale || submitted.bid_step !== undefined))
        throw new TenderWorkflowError('Provide a single bid step for the selected auction type.');
      const input=submitted?.bid_step===undefined ? submitted : {...submitted,bid_decrement:submitted.bid_step};
      if (typeof input?.id!=='string'||!input.id.trim()||seen.has(input.id))
        throw new TenderWorkflowError('Each amended lot must have a distinct lot identifier.');
      seen.add(input.id);
      if ('auction_type' in input) throw new TenderWorkflowError('Auction type is locked.',409);
      const lot=db.prepare('SELECT * FROM editor_lots WHERE id=? AND auction_id=?').get(input.id,auction.id) as any;
      if (!lot) throw new TenderWorkflowError('An amended lot is no longer available. Submit a new request.',409);
      const patch={id:input.id,quantity:null as number|null,reserve_price:null as number|null,bid_decrement:null as number|null};
      for (const key of Object.keys(lotFields) as (keyof typeof lotFields)[]) {
        if (!present(input[key])) continue;
        if (!positive(input[key])) throw new TenderWorkflowError(`${lotFields[key]} must be a positive number.`);
        if (key==='reserve_price' && (sale ? Number(input[key])<Number(lot.start_price) : Number(input[key])>Number(lot.start_price)))
          throw new TenderWorkflowError(sale?'Reserve cannot be below the starting price.':'Reserve cannot exceed the starting price.');
        patch[key]=Number(input[key]);
        add(`${lot.id}:${key}`,`${lot.product_name} · ${sale && key==='bid_decrement'?'Bid increment':lotFields[key]}`,lot[key],patch[key],key==='quantity'?undefined:'money');
        if (key==='reserve_price') dependencies.push(lot.start_price);
      }
      if (patch.quantity===null && patch.reserve_price===null && patch.bid_decrement===null)
        throw new TenderWorkflowError('Each amended lot must include at least one change.');
      lotUpdates.push(patch);
    }
  }
  if (type==='delivery_terms'||type==='comprehensive') {
    for (const [key,label] of Object.entries(termsFields)) {
      if (!present(details[key])) continue;
      if (typeof details[key]!=='string') throw new TenderWorkflowError(`${label} must be text.`);
      terms[key]=details[key];
      add(key,label,auction[key]??null,details[key]);
    }
  }
  if (type!=='general' && !changes.length) throw new TenderWorkflowError('Add the requested amendment changes.');
  // A later schedule change can affect whether the approved request can still apply.
  const baseline=hash([auction.status,originalSchedule?.start.toISOString()??auction.scheduled_start,
    changes.map(({key,label,before})=>[key,label,before]),dependencies]);
  return {snapshot:{changes,baseline},schedule,lotUpdates,terms};
}

export function reviewToken(id:string,snapshot:Snapshot) {
  return hash([id,snapshot]);
}

export function legacyAmendmentChanges(type:string,details:any):Change[] {
  const result:Change[]=[];
  const add=(key:string,label:string,value:unknown,kind?:Change['kind'])=>{
    if (typeof value==='string'||typeof value==='number') result.push({key,label,before:null,proposed:value,kind});
  };
  if (type==='reschedule'||type==='comprehensive') {
    add('start','Scheduled start',details.new_scheduled_start,'time');
    add('duration','Duration',details.duration_minutes,'minutes');
  }
  if ((type==='quantity_ceiling'||type==='comprehensive') && Array.isArray(details.lots)) {
    details.lots.forEach((lot:any,index:number)=>{
      for (const [key,label] of Object.entries(lotFields))
        add(`lot-${index}:${key}`,`Lot ${lot?.id||index+1} · ${label}`,lot?.[key],key==='quantity'?undefined:'money');
    });
  }
  if (type==='delivery_terms'||type==='comprehensive') {
    for (const [key,label] of Object.entries(termsFields)) add(key,label,details[key]);
  }
  return result;
}
