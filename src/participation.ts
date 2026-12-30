import type Database from 'better-sqlite3';
import type {LotRow} from './auction-repository.js';

type DB=Database.Database;
export function migrateParticipation(db:DB){
  const columns=db.prepare('PRAGMA table_info(auctions)').all() as {name:string}[];
  if(!columns.some(c=>c.name==='bid_visibility')){
    db.exec(`ALTER TABLE auctions ADD COLUMN bid_visibility TEXT NOT NULL DEFAULT 'price_rank' CHECK(bid_visibility IN ('price_rank','rank_only'));
      ALTER TABLE auctions ADD COLUMN attendance_complete INTEGER NOT NULL DEFAULT 1;
      UPDATE auctions SET attendance_complete=0;
      CREATE TRIGGER freeze_visibility BEFORE UPDATE OF bid_visibility ON auctions
        WHEN NEW.bid_visibility<>OLD.bid_visibility AND (OLD.status<>'scheduled' OR NEW.status<>'scheduled' OR
          EXISTS(SELECT 1 FROM bids b JOIN lots l ON l.id=b.lot_id WHERE l.auction_id=OLD.id))
        BEGIN SELECT RAISE(ABORT,'Bidding rules are locked'); END;`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS room_visits(
    id INTEGER PRIMARY KEY,auction TEXT NOT NULL,vendor TEXT NOT NULL,entered INTEGER NOT NULL,
    waiting INTEGER NOT NULL,live_since INTEGER,last_seen INTEGER NOT NULL,departed INTEGER,interrupted INTEGER DEFAULT 0);
    CREATE UNIQUE INDEX IF NOT EXISTS open_visit ON room_visits(auction,vendor) WHERE departed IS NULL;
    CREATE INDEX IF NOT EXISTS visit_history ON room_visits(auction,vendor,entered);
    CREATE INDEX IF NOT EXISTS bid_ranking ON bids(lot_id,vendor_id,amount,id);`);
}

// Called once per host startup. Never count unobserved downtime.
export function resumeVisits(db:DB) {
  db.prepare('UPDATE room_visits SET departed=last_seen,interrupted=1 WHERE departed IS NULL').run();
}
export function enterVisit(db:DB,id:string,vendor:string){
  const now=Date.now();
  db.prepare(`INSERT OR IGNORE INTO room_visits(auction,vendor,entered,waiting,live_since,last_seen)
    SELECT id,?,?,status='scheduled',CASE WHEN status IN ('live','extended') THEN ? END,?
    FROM auctions WHERE id=? AND (status='scheduled' OR (status IN ('live','extended') AND julianday(current_end)>julianday('now')))`)
    .run(vendor,now,now,now,id);
}
export function leaveVisit(db:DB,id:string,vendor:string){
  if(db.open) db.prepare(`UPDATE room_visits SET departed=max(entered,?),last_seen=max(entered,?)
    WHERE auction=? AND vendor=? AND departed IS NULL`).run(Date.now(),Date.now(),id,vendor);
}
export function finishVisits(db:DB,id:string,end:number){
  db.prepare('UPDATE room_visits SET departed=max(entered,?),last_seen=max(entered,?) WHERE auction=? AND departed IS NULL').run(end,end,id);
}
export function heartbeat(db:DB){
  if(!db.prepare('SELECT 1 FROM room_visits WHERE departed IS NULL AND last_seen<=? LIMIT 1').get(Date.now()-5000)) return;
  db.prepare('UPDATE room_visits SET last_seen=? WHERE departed IS NULL AND last_seen<=?').run(Date.now(),Date.now()-5000);
}

export function standings(db:DB,id:string,lot?:string){
  const type=db.prepare('SELECT auction_type FROM auctions WHERE id=?').pluck().get(id);
  if (type===undefined) return [];
  if (type!=='forward' && type!=='reverse') throw new Error('Unknown auction type');
  const order=type==='forward'?'DESC':'ASC';
  return db.prepare(`WITH best AS (
    SELECT b.vendor_id,b.lot_id,b.amount,b.id,v.company_name,l.product_name,
      row_number() OVER(PARTITION BY b.lot_id,b.vendor_id ORDER BY b.amount ${order},b.id) AS pick
    FROM bids b JOIN lots l ON l.id=b.lot_id JOIN vendors v ON v.id=b.vendor_id
    WHERE l.auction_id=? ${lot==null?'':'AND b.lot_id=?'})
    SELECT vendor_id,lot_id,company_name,product_name,amount,
      row_number() OVER(PARTITION BY lot_id ORDER BY amount ${order},id) AS rank FROM best WHERE pick=1
      ORDER BY lot_id,rank`).all(id,...(lot==null?[]:[lot])) as {vendor_id:string;lot_id:string;amount:number;rank:number}[];
}

export function privateLots(db:DB,id:string,lots:LotRow[],vendor?:string){
  const blind=db.prepare("SELECT bid_visibility FROM auctions WHERE id=?").pluck().get(id)==='rank_only';
  const mine=new Map((vendor?standings(db,id):[]).filter(r=>r.vendor_id===vendor).map(r=>[r.lot_id,r]));
  return lots.map(({reserve_price,current_l1_vendor_id,current_l1_vendor_name,current_lowest_bid,...rest})=>{
    const own=mine.get(rest.id);
    return {...rest,rankOnly:blind,myRank:own?.rank??null,myLastBid:own?.amount??null,
      current_l1_vendor_id:vendor&&vendor===current_l1_vendor_id?vendor:null,
      current_l1_vendor_name:vendor&&vendor===current_l1_vendor_id?current_l1_vendor_name:null,
      current_lowest_bid:blind?null:current_lowest_bid};
  });
}

export function attendance(db:DB,auction:any,admin:boolean){
  const id=auction.id,now=Date.now();
  const visits=db.prepare('SELECT * FROM room_visits WHERE auction=? ORDER BY id').all(id) as any[];
  const suppliers=db.prepare(`SELECT v.id,v.company_name,max(i.is_revoked=0) AS invited FROM auction_invites i
    JOIN vendors v ON v.id=i.vendor_id WHERE i.auction_id=? AND i.role='vendor' GROUP BY v.id ORDER BY v.company_name,v.id`).all(id) as any[];
  const counts=db.prepare(`SELECT b.vendor_id,l.lot_number,l.product_name,count(*) AS total FROM bids b JOIN lots l ON l.id=b.lot_id
    WHERE l.auction_id=? GROUP BY b.vendor_id,l.id ORDER BY l.lot_number`).all(id) as any[];
  // Preserve SQL order within each bidder while scanning each list only once.
  const byVendor=(items:any[],key:'vendor'|'vendor_id')=>{
    const groups=new Map<string,any[]>();
    for(const item of items){
      const group=groups.get(item[key]);
      if(group) group.push(item);
      else groups.set(item[key],[item]);
    }
    return groups;
  };
  const histories=byVendor(visits,'vendor');
  const bidCounts=byVendor(counts,'vendor_id');
  const rows=suppliers.map(v=>{
    const history=histories.get(v.id)??[];
    const last=history.at(-1),live=history.find(t=>t.live_since!=null);
    const lots=bidCounts.get(v.id)??[];
    const bids=lots.reduce((n,l)=>n+l.total,0);
    const present=!!last||bids>0;
    return {name:v.company_name,invited:!!v.invited,present,waiting:history.some(t=>t.waiting),live:!!live||bids>0,
      connected:!!last&&last.departed==null,bids,...(admin?{vendor:v.id,first:history[0]?.entered,firstLive:live?.live_since,
        last:last?.departed??(last?now:null),reconnects:Math.max(0,history.length-1),
        duration:history.reduce((n,t)=>n+Math.max(0,(t.departed??now)-t.entered),0),history,lots}:{})};
  });
  const closed=['ended','cancelled'].includes(auction.status);
  return {admin,auction_type:auction.auction_type,complete:!!auction.attendance_complete,invited:rows.filter(r=>r.invited).length,
    present:rows.filter(r=>r.present).length,live:rows.filter(r=>r.live).length,bidders:rows.filter(r=>r.bids).length,
    ...(admin||!closed?{rows,ranking:standings(db,id)}:{})};
}
