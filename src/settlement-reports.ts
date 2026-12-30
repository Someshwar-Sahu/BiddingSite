import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import type {Response} from 'express';
import {randomUUID} from 'node:crypto';
import {readFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {generateAuctionSettlementPdfFromDb,settlementReference} from './report-generator.js';
import {persistNotification,publishNotification} from './notifications.js';
import {responsibleRecipient} from './responsibility.js';

type DB=Database.Database;

// Queue in the same transaction as every close, including ticker and recovery.
// Older concluded events are materialized on demand without sending historical mail.
export function migrateResults(db:DB) {
  if(!db.prepare("SELECT 1 FROM pragma_table_info('auctions') WHERE name='actual_start'").get())
    db.exec('ALTER TABLE auctions ADD COLUMN actual_start TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS auction_repeats(
    auction_id TEXT PRIMARY KEY REFERENCES auctions(id), source_id TEXT NOT NULL REFERENCES auctions(id),
    kind TEXT NOT NULL CHECK(kind IN ('reauction','duplicate')), request_key TEXT UNIQUE NOT NULL,
    body_hash TEXT NOT NULL, CHECK(auction_id<>source_id));
    CREATE INDEX IF NOT EXISTS repeats_by_source ON auction_repeats(source_id);
    CREATE TABLE IF NOT EXISTS settlement_reports(
      auction_id TEXT PRIMARY KEY REFERENCES auctions(id) ON DELETE CASCADE,
      attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
      notify INTEGER NOT NULL DEFAULT 1, ready_at TEXT, pdf BLOB);
    CREATE TABLE IF NOT EXISTS superseded_settlements(
      auction_id TEXT NOT NULL, deletion_id INTEGER NOT NULL REFERENCES supplier_deletion_audit(id),
      ready_at TEXT NOT NULL, pdf BLOB NOT NULL, PRIMARY KEY(auction_id,deletion_id));
    CREATE INDEX IF NOT EXISTS pending_reports ON settlement_reports(retry_at) WHERE ready_at IS NULL;
    CREATE TRIGGER IF NOT EXISTS queue_settlement AFTER UPDATE OF status ON auctions
    WHEN NEW.status='ended' AND OLD.status IN ('live','extended')
    BEGIN INSERT OR IGNORE INTO settlement_reports(auction_id) VALUES(NEW.id); END;`);
}

// Called inside the existing force-delete transaction. Keep the prior evidence
// private and queue a corrected report without repeating a delivered notice.
export function reviseSettlements(db:DB,deletionId:number|bigint) {
  const affected = `SELECT DISTINCT l.auction_id FROM supplier_deletion_audit d,
    json_each(d.affected_lots_json) item JOIN lots l ON l.id=item.value WHERE d.id=?`;
  db.prepare(`INSERT INTO superseded_settlements(auction_id,deletion_id,ready_at,pdf)
    SELECT auction_id,?,ready_at,pdf FROM settlement_reports
    WHERE pdf IS NOT NULL AND auction_id IN (${affected})`).run(deletionId,deletionId);
  db.prepare(`UPDATE settlement_reports SET pdf=NULL, attempts=0, retry_at=0,
    notify=CASE WHEN ready_at IS NULL THEN notify ELSE 0 END, ready_at=NULL
    WHERE auction_id IN (${affected})`).run(deletionId);
}

const active=new WeakMap<DB,Map<string,Promise<Buffer>>>();
const channels=new WeakMap<DB,Server>();
async function render(db:DB,id:string,generate:typeof generateAuctionSettlementPdfFromDb){
  const auction=db.prepare(`SELECT a.*,o.name company_name,o.gstin FROM auctions a
    LEFT JOIN organizations o ON a.customer_org_id=o.id WHERE a.id=? AND a.status='ended'`).get(id) as any;
  if(!auction) throw Error('Concluded auction required.');
  db.prepare('INSERT OR IGNORE INTO settlement_reports(auction_id,notify) VALUES(?,0)').run(id);
  const saved=db.prepare('SELECT pdf FROM settlement_reports WHERE auction_id=?').pluck().get(id);
  const matches=(bytes:Buffer)=>bytes.includes('('+settlementReference(id,auction.auction_type)+')');
  if(Buffer.isBuffer(saved)) {
    // The pre-direction release only issued Purchase PDFs. Preserve those originals.
    if(matches(saved) || (auction.auction_type==='reverse' && !saved.includes('NexTradeSettlement-'))) return saved;
    // A mismatched document must never be downloaded or trigger another notice.
    db.prepare('UPDATE settlement_reports SET pdf=NULL,ready_at=NULL,notify=0 WHERE auction_id=?').run(id);
  }
  const revision=db.prepare(`SELECT coalesce(max(d.id),0) FROM supplier_deletion_audit d,
    json_each(d.affected_lots_json) item JOIN lots l ON l.id=item.value WHERE l.auction_id=?`).pluck();
  const startedAtRevision=revision.get(id);
  const file=resolve('storage/reports',randomUUID()+'.pdf');
  try {
    await generate(db,auction,file);
    const bytes=await readFile(file);
    if(!bytes.subarray(0,5).equals(Buffer.from('%PDF-')) || !bytes.subarray(-64).includes('%%EOF'))
      throw Error('Incomplete report');
    if(!matches(bytes)) throw Error('Settlement auction mismatch');
    const notice=db.transaction(()=>{
      if(revision.get(id)!==startedAtRevision) throw Error('Settlement changed during rendering');
      const row=db.prepare(`UPDATE settlement_reports SET pdf=?,ready_at=? WHERE auction_id=? AND ready_at IS NULL
        AND EXISTS(SELECT 1 FROM auctions WHERE id=? AND status='ended') RETURNING notify`)
        .get(bytes,new Date().toISOString(),id,id) as {notify:number}|undefined;
      if(!row?.notify) return null;
      const target=responsibleRecipient(db,auction.customer_org_id,'auction',id);
      if(!target.recipient_user_ids.length) return null;
      return persistNotification(db,{...target,recipient_role:'customer',reference_id:id,type:'auction_concluded',
        title:(auction.auction_type==='forward'?'Sale':'Purchase')+' auction report ready: '+id,message:'Review the final bids in your portal. Contact NexTrade Operations for an official copy.',
        target_url:'/customer/auctions/'+encodeURIComponent(id),dedupeKey:JSON.stringify(['report',id])});
    }).immediate();
    publishNotification(channels.get(db)??null,notice);
    const stored=db.prepare('SELECT pdf FROM settlement_reports WHERE auction_id=?').pluck().get(id);
    if(!Buffer.isBuffer(stored)) throw Error('Report unavailable');
    return stored;
  } catch(error){
    if(db.open) db.prepare(`UPDATE settlement_reports SET attempts=attempts+1,
      retry_at=?+min(3600000,15000*(1<<min(attempts,8))) WHERE auction_id=? AND ready_at IS NULL`).run(Date.now(),id);
    throw error;
  } finally {
    await unlink(file).catch(()=>{});
  }
}

export function settlement(db:DB,id:string,generate=generateAuctionSettlementPdfFromDb){
  const jobs=active.get(db)??new Map<string,Promise<Buffer>>();
  active.set(db,jobs);
  const existing=jobs.get(id);
  if(existing) return existing;
  const work=render(db,id,generate).finally(()=>jobs.delete(id));
  jobs.set(id,work);
  return work;
}

export async function downloadSettlement(db:DB,id:string,res:Response,prefix:string){
  try{
    const bytes=await settlement(db,id);
    res.set('Cache-Control','private, no-store').attachment(prefix+'-'+id.replace(/[^a-zA-Z0-9_-]/g,'_')+'.pdf').send(bytes);
  }catch{
    res.status(503).json({error:'Report unavailable. Please retry shortly.'});
  }
}

export function startReports(db:DB,io:Server){
  channels.set(db,io);
  const pending=db.prepare('SELECT auction_id FROM settlement_reports WHERE ready_at IS NULL AND retry_at<=? ORDER BY retry_at,rowid LIMIT 1').pluck();
  let busy=false;
  const timer=setInterval(()=>{
    if(!db.open){clearInterval(timer);return;}
    if(busy) return;
    const id=pending.get(Date.now());
    if(typeof id!=='string') return;
    busy=true;
    void settlement(db,id).catch(()=>console.warn('Auction report generation failed. Retry scheduled.')).finally(()=>{busy=false});
  },1000);
  timer.unref();
  return ()=>{clearInterval(timer);channels.delete(db)};
}
