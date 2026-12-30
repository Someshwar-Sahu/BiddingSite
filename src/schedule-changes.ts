import type Database from 'better-sqlite3';
import {parseUtcTimestamp} from './auction-repository.js';
import type {Server} from 'socket.io';
import {sendEmail} from './email-service.js';
import {formatIst} from './ist-time.js';
import {isPlaceholderVendorEmail} from './vendor-onboarding.js';
import {emitScopedAuctionStatus} from './sockets/auction-events.js';

type DB=Database.Database;
export function migrateSchedule(db:DB) {
  const columns=db.prepare('PRAGMA table_info(auctions)').all() as {name:string}[];
  for(const column of ['reschedule_required','edit_version']) {
    if(!columns.some(c=>c.name===column)) db.exec('ALTER TABLE auctions ADD COLUMN '+column+' INTEGER NOT NULL DEFAULT 0');
  }
  db.exec(`CREATE INDEX IF NOT EXISTS active_auction_clock ON auctions(status)
      WHERE status IN ('live','extended','scheduled') AND coalesce(reschedule_required,0)=0;
    CREATE TABLE IF NOT EXISTS schedule_history (
    id INTEGER PRIMARY KEY,auction_id TEXT NOT NULL, actor TEXT NOT NULL, kind TEXT NOT NULL,
    previous_start TEXT NOT NULL, new_start TEXT NOT NULL, previous_end TEXT NOT NULL, new_end TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS access_interruptions (
      id INTEGER PRIMARY KEY,source TEXT NOT NULL,started TEXT NOT NULL,reported_by TEXT NOT NULL,
      recovered TEXT,resolved_by TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS active_interruption ON access_interruptions(source) WHERE recovered IS NULL;
    CREATE TABLE IF NOT EXISTS missed_closures (auction_id TEXT PRIMARY KEY,observed TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS supplier_updates (
    id INTEGER PRIMARY KEY, auction_id TEXT NOT NULL, vendor_id TEXT NOT NULL, message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, attempts INTEGER NOT NULL DEFAULT 0,
    retry_at INTEGER NOT NULL DEFAULT 0, delivered_at TEXT, retired INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS supplier_feed ON supplier_updates(vendor_id,id);
    CREATE INDEX IF NOT EXISTS supplier_pending ON supplier_updates(retry_at) WHERE delivered_at IS NULL AND retired=0;`);
}

export function hasBids(db:DB,id:string) {
  return !!db.prepare('SELECT 1 FROM bids b JOIN lots l ON l.id=b.lot_id WHERE l.auction_id=? LIMIT 1').get(id);
}

export function recordSchedule(db:DB,previous:any,actor:string,kind:string) {
  db.prepare(`INSERT INTO schedule_history(auction_id,actor,kind,previous_start,new_start,previous_end,new_end)
    SELECT id,?,?,?,scheduled_start,?,scheduled_end FROM auctions WHERE id=?`)
    .run(actor,kind,previous.scheduled_start,previous.scheduled_end,previous.id);
}

export function invited(db:DB,id:string) {
  return db.prepare(`SELECT DISTINCT vendor_id FROM auction_invites WHERE auction_id=? AND role='vendor'
    AND is_revoked=0 AND vendor_id IS NOT NULL`).pluck().all(id) as string[];
}

// Only fixed descriptions, public references and approved times reach suppliers.
export function supplierUpdate(db:DB,id:string,kind:'changed'|'cancelled'|'missed',before:string[]=[]) {
  if(!db.inTransaction) throw Error('Supplier updates require a transaction.');
  const current=new Set(invited(db,id));
  const {scheduled_start:start,auction_type}=db.prepare('SELECT scheduled_start,auction_type FROM auctions WHERE id=?').get(id) as {scheduled_start:string;auction_type:string};
  const message=kind==='cancelled'?'Auction cancelled. Bidding is closed.':
    kind==='missed'?'Start postponed. Await a new schedule.':
    'Auction updated. Review the latest lots, rules and terms before bidding. Starts '+formatIst(new Date(start))+'.';
  for(const vendor of new Set([...before,...current])){
    db.prepare('UPDATE supplier_updates SET retired=1 WHERE auction_id=? AND vendor_id=? AND delivered_at IS NULL').run(id,vendor);
    db.prepare('INSERT INTO supplier_updates(auction_id,vendor_id,message) VALUES (?,?,?)')
      .run(id,vendor,current.has(vendor)?(auction_type==='forward'?'Sale · ':'Purchase · ')+message:'Your invitation was withdrawn.');
  }
}

export function publishEdit(db:DB,io:Server|undefined,id:string,previous:string[]=[]) {
  if(!io) return;
  const company=db.prepare('SELECT customer_org_id FROM auctions WHERE id=?').pluck().get(id) as string;
  emitScopedAuctionStatus(io,db,id,company,'scheduled');
  io.to('auction:'+id).emit('schedule_changed',{auctionId:id});
  const retained=new Set(invited(db,id));
  for(const vendor of previous) if(!retained.has(vendor)) io.to('vendor:'+vendor).emit('auctions_updated');
}

// Run once before listening. A normal clock tick crossing the start is not a restart.
export function recoverSchedules(db:DB,now=Date.now(),expiredOnly=false) {
  db.transaction(()=>{
    const rows=db.prepare("SELECT * FROM auctions WHERE status='scheduled' AND reschedule_required=0").all() as any[];
    for(const row of rows) {
      const start=parseUtcTimestamp(row.scheduled_start).getTime();
      if(start>now || (expiredOnly && parseUtcTimestamp(row.current_end).getTime()>now)) continue;
      db.prepare('UPDATE auctions SET reschedule_required=1,edit_version=edit_version+1 WHERE id=?').run(row.id);
      recordSchedule(db,row,'system','Missed start detected');
      supplierUpdate(db,row.id,'missed');
    }
  }).immediate();
}

export async function deliverSupplierUpdate(db:DB,send=sendEmail){
  const job=db.transaction(()=>{
    const row=db.prepare(`SELECT n.*,v.email,v.status,v.approval_revoked,v.password_hash<>'' AS activated
      FROM supplier_updates n LEFT JOIN vendors v ON v.id=n.vendor_id
      WHERE n.retired=0 AND n.delivered_at IS NULL AND n.retry_at<=? ORDER BY n.id LIMIT 1`).get(Date.now()) as any;
    if(!row) return;
    if(!row.email || isPlaceholderVendorEmail(row.email) || row.status!=='approved' || row.approval_revoked || !row.activated) {
      db.prepare('UPDATE supplier_updates SET retired=1 WHERE id=?').run(row.id);
      return;
    }
    db.prepare('UPDATE supplier_updates SET attempts=attempts+1,retry_at=? WHERE id=?')
      .run(Date.now()+300000,row.id);
    return row;
  }).immediate();
  if(!job) return false;
  const reference=String(job.auction_id).replace(/[^A-Za-z0-9_-]/g,'');
  const base=process.env.APP_BASE_URL || 'http://localhost:'+(process.env.PORT||3000);
  const portal=new URL('/vendor/dashboard',base).href.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
  const result=await send({to:job.email,subject:'NexTrade update '+reference,
    html:'<p>'+reference+' · '+job.message+'</p><a href="'+portal+'">Open Bidder Hub</a>'}).catch(()=>({success:false}));
  if(db.open && result.success) db.prepare('UPDATE supplier_updates SET delivered_at=CURRENT_TIMESTAMP WHERE id=?').run(job.id);
  return result.success;
}
export function startSupplierUpdates(db:DB) {
  if(!(process.env.SMTP_USER && process.env.SMTP_PASS) && !process.env.RESEND_API_KEY) return ()=>{};
  const pending=db.prepare('SELECT 1 FROM supplier_updates WHERE retired=0 AND delivered_at IS NULL AND retry_at<=? LIMIT 1');
  let busy=false;
  const timer=setInterval(()=>{
    if(!db.open || busy) return;
    busy=true;
    void Promise.resolve().then(()=>db.open && pending.get(Date.now()) ? deliverSupplierUpdate(db) : false)
      .catch(()=>console.warn('Supplier notice delivery will retry.')).finally(()=>{busy=false;});
  },2000);
  timer.unref();
  return ()=>clearInterval(timer);
}
