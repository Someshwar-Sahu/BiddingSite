import type Database from 'better-sqlite3';
import {BillingSettingsError,type JsonRecord} from './settings-history.js';

const labels:Record<string,string>={
  business:'Business Profile Updated',bank:'Bank Details Changed',policy:'Billing Policy Updated','company-profile':'Customer Billing Profile Updated',
  'company-policy':'Company Billing Policy Updated',contacts:'Authorized Billing Contacts Changed','pin-setup':'Security PIN Configured',
  'pin-change':'Security PIN Changed','pin-reset':'Security PIN Reset','pin-lockout':'Security PIN Locked',
  'pin-password-lockout':'Password Confirmation Locked',
};
const fields:Record<string,string>={
  brand:'Trading name',legalName:'Legal name',constitution:'Business constitution',address:'Address',email:'Email',phone:'Telephone',
  signatory:'Authorized signatory',designation:'Signatory designation',taxStatus:'GST registration status',gstin:'GSTIN',contact:'Billing contact',
  bankName:'Bank name',holder:'Account holder',accountNumber:'Account number (masked)',ifsc:'IFSC',branch:'Branch',employeeIds:'Authorized employees',
  unpaidAuctionLimit:'Unpaid auction limit',payLaterDays:'Pay-later deadline (days)',cancellationCutoffMinutes:'Cancellation cutoff (minutes)',
  verificationGraceMinutes:'Verification grace (minutes)',proposedFeePaise:'Proposed fee',quotationValidityDays:'Quotation validity (days)',
  reminderDays:'Reminder offsets (days before due)',logo:'Business logo',
};
const allowedFields:Record<string,string[]>={
  business:['brand','legalName','constitution','address','email','phone','signatory','designation','taxStatus','gstin','logo'],
  'company-profile':['legalName','address','gstin','contact','email','phone'],
  bank:['bankName','holder','accountNumber','ifsc','branch'],contacts:['employeeIds'],
  policy:['proposedFeePaise','unpaidAuctionLimit','payLaterDays','cancellationCutoffMinutes','verificationGraceMinutes','quotationValidityDays','reminderDays'],
  'company-policy':['unpaidAuctionLimit','payLaterDays','cancellationCutoffMinutes','verificationGraceMinutes'],
};

type AuditRow={id:number;action:string;actor:string;actor_id:string;organization_id:string|null;company:string|null;recorded_at:string;
  revision:number|null;previous_revision:number|null;reason:string|null;document:string|null;previous_document:string|null;
  logo_digest:string|null;previous_logo_digest:string|null};
const auditJoin=`FROM billing_settings_audit a JOIN platform_users u ON u.id=a.actor_id
  LEFT JOIN organizations o ON o.id=a.organization_id`;
const versionJoin=`LEFT JOIN billing_setting_versions v ON v.revision=a.revision
  LEFT JOIN billing_setting_versions p ON p.revision=a.previous_revision`;
const columns=`a.id,a.action,a.organization_id,a.recorded_at,a.revision,a.previous_revision,u.id AS actor_id,u.full_name AS actor,
  o.name AS company,v.reason,v.document,p.document AS previous_document,v.logo_digest,p.logo_digest AS previous_logo_digest`;

function metadata(row:AuditRow) {
  return {id:row.id,action:row.action,label:labels[row.action]??'Billing Settings Event',organization_id:row.organization_id,
    company:row.company,actor:row.actor,actor_id:row.actor_id,recorded_at:row.recorded_at,
    revision:row.revision,previous_revision:row.previous_revision};
}
function parse(doc:string|null):JsonRecord|null {return doc?JSON.parse(doc):null;}
export function maskBank(values:JsonRecord|null) {
  if (!values) return null;
  const {accountNumber,bankName,holder,ifsc,branch}=values;
  return {bankName,holder,ifsc,branch,accountMask:typeof accountNumber==='string'?'•••• '+accountNumber.slice(-4):null};
}
function redactReason(row:AuditRow,current:JsonRecord|null,previous:JsonRecord|null) {
  let reason=row.reason;
  if (row.action==='bank' && reason) {
    for (const number of [current?.accountNumber,previous?.accountNumber]) {
      if (typeof number==='string' && number) reason=reason.split(number).join('•••• '+number.slice(-4));
    }
  }
  return reason;
}
function dateBoundary(value:unknown,after=false) {
  if (value===undefined || value==='') return null;
  if (typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BillingSettingsError('Choose a valid audit date.');
  const ms=Date.parse(value+'T00:00:00+05:30');
  if (!Number.isFinite(ms) || new Date(ms+330*60_000).toISOString().slice(0,10)!==value)
    throw new BillingSettingsError('Choose a valid audit date.');
  return new Date(ms+(after?86_400_000:0)).toISOString();
}

export function auditFilters(db:Database.Database) {
  return {actions:Object.entries(labels).map(([id,primary])=>({id,primary})),
    actors:db.prepare(`SELECT DISTINCT u.id,u.full_name AS primaryName,u.email FROM billing_settings_audit a
      JOIN platform_users u ON u.id=a.actor_id ORDER BY u.full_name,u.id LIMIT 200`).all()};
}

export function listSettingsAudit(db:Database.Database,query:Record<string,unknown>) {
  const raw=query.page??'1';
  if (typeof raw!=='string' || !/^[1-9]\d{0,5}$/.test(raw)) throw new BillingSettingsError('Enter a valid history page.');
  const page=Number(raw),pageSize=10;
  const filters:string[]=[],args:string[]=[];
  for (const [key,column] of [['kind','a.action'],['organizationId','a.organization_id'],['actorId','a.actor_id']] as const) {
    const value=query[key];
    if (value===undefined || value==='') continue;
    if (typeof value!=='string' || value.length>200) throw new BillingSettingsError('Choose a valid audit filter.');
    filters.push(column+'=?');args.push(value);
  }
  const from=dateBoundary(query.from),to=dateBoundary(query.to,true);
  if (from && to && from>=to) throw new BillingSettingsError('The end date must be on or after the start date.');
  if (from) {filters.push('a.recorded_at>=?');args.push(from);}
  if (to) {filters.push('a.recorded_at<?');args.push(to);}
  if (query.q!==undefined && query.q!=='') {
    if (typeof query.q!=='string' || query.q.length>100) throw new BillingSettingsError('Enter a shorter audit search.');
    const term=query.q.trim().toLowerCase();
    const matchingActions=Object.keys(labels).filter(action=>labels[action].toLowerCase().includes(term));
    const pieces=['u.full_name','u.email','o.name','o.id','CAST(a.revision AS TEXT)'].map(column=>'instr(lower('+column+'),?)>0');
    args.push(...pieces.map(()=>term));
    if (matchingActions.length) {pieces.push('a.action IN ('+matchingActions.map(()=>'?').join(',')+')');args.push(...matchingActions);}
    filters.push('('+pieces.join(' OR ')+')');
  }
  const where=filters.length?'WHERE '+filters.join(' AND '):'';
  const total=db.prepare(`SELECT COUNT(*) ${auditJoin} ${where}`).pluck().get(...args);
  const rows=db.prepare(`SELECT ${columns} ${auditJoin} ${versionJoin} ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`)
    .all(...args,pageSize,(page-1)*pageSize) as AuditRow[];
  const entries=rows.map(row=>{
    const entry=metadata(row);
    // Scoped history endpoints retain their bounded summaries.
    if (query.kind==='bank') return {...entry,current:maskBank(parse(row.document)),previous:maskBank(parse(row.previous_document))};
    if (query.kind==='contacts') {
      const contactSnapshot=(doc:string|null)=>doc?{employeeIds:parse(doc)?.employeeIds}:null;
      return {...entry,current:contactSnapshot(row.document),previous:contactSnapshot(row.previous_document)};
    }
    return entry;
  });
  return {entries,page,pageSize,total};
}

function display(db:Database.Database,key:string,value:unknown) {
  if (value===null || value===undefined || value==='') return null;
  if (key==='accountNumber') return '•••• '+String(value).slice(-4);
  if (key==='logo') return 'Configured image · '+String(value).slice(0,12);
  if (key==='proposedFeePaise' && typeof value==='number' && Number.isSafeInteger(value)) {
    const exact=BigInt(value);
    return '₹'+new Intl.NumberFormat('en-IN').format(exact/100n)+'.'+String(exact%100n).padStart(2,'0');
  }
  if (key==='employeeIds' && Array.isArray(value)) {
    const person=db.prepare('SELECT full_name FROM platform_users WHERE id=?').pluck();
    return value.length?value.map(id=>String(person.get(id)??'Former employee')+' ('+id+')').join(', '):'None';
  }
  if (key==='taxStatus') return value==='gst-registered'?'GST registered':'GST unregistered';
  if (Array.isArray(value)) return value.length?value.join(', '):'None';
  if (typeof value==='string' || typeof value==='number') return String(value);
  return null;
}

export function settingsAuditDetails(db:Database.Database,id:number) {
  const row=db.prepare(`SELECT ${columns} ${auditJoin} ${versionJoin} WHERE a.id=?`).get(id) as AuditRow|undefined;
  if (!row) throw new BillingSettingsError('Audit event not found.',404);
  const current=parse(row.document),previous=parse(row.previous_document);
  const changes=[];
  for (const key of allowedFields[row.action]??[]) {
    const before=key==='logo'?row.previous_logo_digest:previous?.[key];
    const after=key==='logo'?row.logo_digest:current?.[key];
    if (JSON.stringify(before??null)===JSON.stringify(after??null)) continue;
    const previousRecorded=previous!==null && (key==='logo' || Object.hasOwn(previous,key));
    changes.push({label:fields[key],previous:previousRecorded?display(db,key,before):null,current:display(db,key,after),previousRecorded});
  }
  return {...metadata(row),reason:redactReason(row,current,previous),hasPrevious:Boolean(previous),changes};
}
