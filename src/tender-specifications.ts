import {compatibleLots, neutralLots} from './auction-lifecycle.js';
import type {AuctionType} from './auction-rules.js';
import { auctionNumber, validLotsFor } from './auction-validation.js';

export function tenderLots(request: {auction_type:AuctionType;lots_json:string}) {
  return compatibleLots(request.auction_type,readJson(request.lots_json));
}

export function validStoredLots(request: {auction_type:AuctionType;lots_json:string}) {
  return validLotsFor(request.auction_type,neutralLots(tenderLots(request)),'historical_tender');
}

const textFields={
  title:'Tender title',category:'Procurement category',delivery_location:'Delivery site',special_terms:'Commercial terms',
  payment_terms:'Payment terms',delivery_timeline:'Delivery timeline',compliance_requirements:'Compliance requirements',
  special_instructions:'Special instructions',
} as const;

export class TenderWorkflowError extends Error {
  constructor(message:string,readonly status=400) { super(message); }
}

function readJson(value:string) {
  try {return JSON.parse(value);} catch {return null;}
}

function tenderStart(value:unknown,legacy:boolean) {
  if (typeof value!=='string') return NaN;
  const match=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
  if (!match || (!legacy && !match[5])) return NaN;
  const [,date,time,seconds='00',fraction='',zone='Z']=match;
  const wall=Date.parse(`${date}T${time}:${seconds}${fraction}Z`);
  if (!Number.isFinite(wall) || new Date(wall).toISOString().slice(0,19)!==`${date}T${time}:${seconds}`) return NaN;
  return Date.parse(`${date}T${time}:${seconds}${fraction}${zone}`);
}

export function tenderSchedule(start:unknown,duration:unknown,legacy=false) {
  const startTime=tenderStart(start,legacy);
  const minutes=auctionNumber(duration);
  const end=new Date(startTime+minutes*60000);
  if (!Number.isFinite(minutes) || minutes<=0 || !Number.isFinite(end.getTime()) || end.getTime()<=startTime) return null;
  return {start:new Date(startTime),end,minutes};
}

function canonicalVendors(value:unknown) {
  if (!Array.isArray(value)) return value;
  const text=(input:unknown)=>typeof input==='string'?input.trim():'';
  return value.filter(item=>item && (!item.role || item.role==='vendor')).map(item=>({
    vendor_id:item.vendor_id || item.id || null,
    company_name:text(item.company_name),email:text(item.email).toLowerCase(),phone:text(item.phone),
    contact_person:text(item.contact_person),gstin:text(item.gstin),pan:text(item.pan),
  }));
}

// New snapshots use bid_step. Convert copies only, never rewrite old revisions.
export function serializePurchaseLots(lots: any[]) {
  return JSON.stringify(lots.map(({bid_decrement, ...fields}) => {
    if ('bid_step' in fields) throw new TenderWorkflowError('Unexpected bid step field.');
    return {...fields, bid_step:bid_decrement};
  }));
}

export function purchaseLotsFromJson(json:string): any[] {
  const lots=readJson(json);
  if (!Array.isArray(lots)) return [];
  return lots.map(lot => {
    if (!lot || typeof lot !== 'object' || !('bid_step' in lot)) return lot;
    if ('bid_decrement' in lot) throw new TenderWorkflowError('Ambiguous stored bid step.');
    const {bid_step,...fields}=lot;
    return {...fields,bid_decrement:bid_step};
  });
}

function canonicalLots(value:unknown,category:string) {
  if (!Array.isArray(value)) return value;
  return value.map(lot=>lot && typeof lot==='object'?{
    product_name:String(lot.product_name??'').trim(),category:String(lot.category||category||'General').trim(),
    quantity:Number(lot.quantity),uom:String(lot.uom || 'Nos').trim(),reserve_price:Number(lot.reserve_price),
    start_price:Number(lot.start_price==null || lot.start_price===''?lot.reserve_price:lot.start_price),
    bid_decrement:Number(lot.bid_decrement==null || lot.bid_decrement===''?5:lot.bid_decrement),
    specifications:String(lot.specifications??'').slice(0,10000).trim(),
  }:lot);
}

export function specificationPatch(existing:any,body:any) {
  const changes:Record<string,string|number>={};
  const fields:string[]=[];
  const change=(key:string,label:string,value:string|number)=>{changes[key]=value;fields.push(label);};
  for (const [key,label] of Object.entries(textFields)) {
    if (body[key]===undefined) continue;
    if (body[key]!==null && typeof body[key]!=='string') throw new TenderWorkflowError(`Invalid ${label.toLowerCase()}.`);
    const value=(body[key]??'').trim();
    if (key==='title' && !value) throw new TenderWorkflowError('Enter a tender title.');
    const current=key==='special_instructions' && !existing.instructions_explicit
      ? existing.special_instructions || existing.special_terms || 'Standard Procurement Settlement' : existing[key];
    if (value!==String(current??'').trim()) {
      change(key,label,value);
      if (key==='special_instructions') changes.instructions_explicit=1;
    }
  }
  if (body.target_date!==undefined || body.duration_minutes!==undefined) {
    const start=body.target_date===undefined?existing.target_date:body.target_date;
    const minutes=body.duration_minutes===undefined?existing.duration_minutes:body.duration_minutes;
    const schedule=tenderSchedule(start,minutes,body.target_date===undefined);
    if (!schedule) throw new TenderWorkflowError('Enter a valid auction start date, time and positive duration.');
    if (schedule.start.getTime()!==tenderStart(existing.target_date,true)) {
      if (schedule.start.getTime()<=Date.now()) throw new TenderWorkflowError('The revised auction start must be in the future.');
      change('target_date','Auction start',schedule.start.toISOString());
    }
    if (schedule.minutes!==Number(existing.duration_minutes)) change('duration_minutes','Auction duration',schedule.minutes);
  }
  const type = body.auction_type === undefined ? existing.auction_type : body.auction_type;
  if (type !== 'reverse' && type !== 'forward') throw new TenderWorkflowError('Invalid auction type.');
  const switching = type !== existing.auction_type;
  if (switching) {
    if (existing.status !== 'pending_review' || existing.converted_auction_id)
      throw new TenderWorkflowError('Published auction type is locked.',409);
    change('auction_type','Auction type',type);
  }
  if (body.lots!==undefined || switching) {
    const prior = tenderLots(existing);
    const next = body.lots === undefined ? prior : compatibleLots(type,body.lots);
    if (!validLotsFor(type,neutralLots(next),'submitted_tender'))
      throw new TenderWorkflowError('Check lot quantities, bid steps and starting prices for this auction type.');
    if (switching || JSON.stringify(canonicalLots(prior,existing.category))!==JSON.stringify(canonicalLots(next,existing.category)))
      change('lots_json','Lot specifications',JSON.stringify(neutralLots(next)));
  }
  if (body.suggested_vendors!==undefined) {
    if (!Array.isArray(body.suggested_vendors)) throw new TenderWorkflowError('Invalid suggested vendor list.');
    if (JSON.stringify(canonicalVendors(readJson(existing.suggested_vendors_json)??[]))!==JSON.stringify(canonicalVendors(body.suggested_vendors)))
      change('suggested_vendors_json','Suggested vendors',JSON.stringify(body.suggested_vendors));
  }
  return {changes,fields};
}

export function tenderWorkflow(request:any,now=Date.now()) {
  const pending=request.status==='pending_review' && !request.converted_auction_id;
  const schedule=tenderSchedule(request.target_date,request.duration_minutes,true);
  const scheduleState=!schedule?'invalid':schedule.start.getTime()<=now?'expired':'future';
  const buyerApproved=request.buyer_approved_version===request.specification_version && Number(request.customer_approved)===1;
  const adminReviewed=request.admin_reviewed_version===request.specification_version;
  const conversionBlock=!pending?'This tender is no longer awaiting conversion.':
    scheduleState==='invalid'?'Set a valid future auction schedule before conversion.':
    scheduleState==='expired'?'The approved start time has passed. Set a revised future schedule and obtain the required approvals.':
    !buyerApproved?'Buyer approval of the current specifications is required.':
    !adminReviewed?'Admin operational review of the current specifications is required.':null;
  return {buyer_approved:buyerApproved,admin_reviewed:adminReviewed,schedule_state:scheduleState,conversion_block:conversionBlock,
    approved_end:schedule?.end.toISOString()??null,changed_fields:readJson(request.changed_specification_fields)??[]};
}
