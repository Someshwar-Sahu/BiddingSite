import {Router} from 'express';
import type Database from 'better-sqlite3';
import {attendance} from '../participation.js';
import {parseUtcTimestamp} from '../auction-repository.js';
import {formatIst} from '../ist-time.js';
import {registerWorkbook} from '../register-xlsx.js';

type DB=Database.Database;
const decisions=['Pending review','Successful','Unsuccessful'];
// The latest revision is the current value. No financial columns on public auction records.
export function migrateRegister(db:DB){
  db.exec(`CREATE TABLE IF NOT EXISTS deadline_extensions(
    id INTEGER PRIMARY KEY,auction_id TEXT NOT NULL,previous_end TEXT NOT NULL,new_end TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS extensions_by_auction ON deadline_extensions(auction_id,id);
    CREATE TRIGGER IF NOT EXISTS record_deadline_extension AFTER UPDATE OF current_end ON auctions
      WHEN OLD.status IN ('live','extended') AND NEW.status='extended'
        AND julianday(NEW.current_end)>julianday(OLD.current_end)
      BEGIN INSERT INTO deadline_extensions(auction_id,previous_end,new_end) VALUES(NEW.id,OLD.current_end,NEW.current_end); END;
    CREATE TABLE IF NOT EXISTS register_revisions(
    auction TEXT NOT NULL REFERENCES auctions(id), version INTEGER NOT NULL CHECK(version>0),
    actor TEXT NOT NULL, recorded TEXT NOT NULL, assessment TEXT NOT NULL
      CHECK(assessment IN ('Pending review','Successful','Unsuccessful')),
    fee INTEGER CHECK(fee IS NULL OR (typeof(fee)='integer' AND fee BETWEEN 0 AND 9007199254740991)),
    received INTEGER NOT NULL CHECK(typeof(received)='integer' AND received BETWEEN 0 AND coalesce(fee,0)),
    remarks TEXT NOT NULL CHECK(length(remarks)<=2000), PRIMARY KEY(auction,version));
    CREATE TRIGGER IF NOT EXISTS register_no_update BEFORE UPDATE ON register_revisions
      BEGIN SELECT RAISE(ABORT,'Append a correction instead'); END;
    CREATE TRIGGER IF NOT EXISTS register_no_delete BEFORE DELETE ON register_revisions
      BEGIN SELECT RAISE(ABORT,'Register history is permanent'); END;`);
  for(const column of ['override_reason','auction_status']){
    if(!db.prepare("SELECT 1 FROM pragma_table_info('register_revisions') WHERE name=?").get(column))
      db.exec('ALTER TABLE register_revisions ADD COLUMN '+column+' TEXT');
  }
}
function paise(input:unknown){
  if(typeof input!=='string'||!/^\d{1,14}(?:\.\d{1,2})?$/.test(input)) return NaN;
  const [whole,part='']=input.split('.');
  return Number(whole+part.padEnd(2,'0'));
}
const amount=(n:number|bigint)=>String(BigInt(n)/100n)+'.'+String(BigInt(n)%100n).padStart(2,'0');
function values(row:any,status?:string){
  const {received=0,remarks='',version=0}=row??{};
  const assessment=row?.assessment??decisions[0];
  const waiting=status!==undefined&&!['ended','cancelled'].includes(status);
  // Defaults apply only to unpriced current records. Never reinterpret a stored revision.
  const fee=row?.fee??(status&&(status==='cancelled'||assessment==='Unsuccessful')?0:null);
  return {version:version??0,assessment,remarks:remarks??'',fee:fee==null?'':amount(fee),received:amount(received??0),
    outstanding:fee==null?'':amount(fee-received),
    payment:fee==null?(waiting?'Awaiting completion':'Unassessed'):fee===0?'No charge':received===fee?'Paid':received?'Partial':'Unpaid'};
}
const summary=`WITH lot_stats AS (
  SELECT l.auction_id,count(*) lots,sum(coalesce(b.total,0)) bids,
    sum(CASE WHEN event.auction_type='forward' THEN b.high>=l.reserve_price ELSE b.low<=l.reserve_price END) met,
    sum(CASE WHEN event.auction_type='forward' THEN b.high<l.reserve_price ELSE b.low>l.reserve_price END) missed
  FROM lots l JOIN auctions event ON event.id=l.auction_id
  LEFT JOIN (SELECT lot_id,min(amount) low,max(amount) high,count(*) total FROM bids GROUP BY lot_id) b ON b.lot_id=l.id
  GROUP BY l.auction_id
), presence AS (
  SELECT auction,vendor FROM room_visits UNION SELECT l.auction_id,b.vendor_id FROM bids b JOIN lots l ON l.id=b.lot_id
), visits AS (SELECT auction,count(*) present FROM presence GROUP BY auction)
SELECT a.id,a.auction_type,a.title,a.customer_org_id org,o.name company,a.responsible_user_id employee,u.full_name responsible,
 a.category,a.status,a.scheduled_start scheduled,a.scheduled_end plannedEnd,a.actual_start started,a.current_end deadline,
 a.attendance_complete complete,coalesce(v.present,0) present,coalesce(s.lots,0) lots,coalesce(s.bids,0) bids,
 (SELECT count(distinct vendor_id) FROM auction_invites WHERE auction_id=a.id AND role='vendor' AND is_revoked=0) invited,
 (SELECT previous_start FROM schedule_history WHERE auction_id=a.id ORDER BY id LIMIT 1) original,
 (SELECT request_number FROM tender_requests WHERE converted_auction_id=a.id LIMIT 1) tender,
 r.version,r.assessment,r.fee,r.received,r.remarks,
 CASE WHEN a.status='cancelled' THEN 'Cancelled' WHEN a.status!='ended' THEN 'Open'
 WHEN coalesce(s.bids,0)=0 THEN 'No bids' WHEN s.met=s.lots THEN 'Reserve met'
 WHEN s.missed=s.lots THEN 'Reserve not met' ELSE 'Mixed' END result
 FROM auctions a LEFT JOIN organizations o ON o.id=a.customer_org_id LEFT JOIN platform_users u ON u.id=a.responsible_user_id
 LEFT JOIN lot_stats s ON s.auction_id=a.id LEFT JOIN visits v ON v.auction=a.id
 LEFT JOIN register_revisions r ON r.auction=a.id AND r.version=(SELECT max(version) FROM register_revisions WHERE auction=a.id)
 ORDER BY julianday(a.scheduled_start) DESC,a.id`;
const stamp=(s:string)=>s?formatIst(parseUtcTimestamp(s),''):'';
function details(db:DB,id:string){
  const auction=db.prepare('SELECT id,status,auction_type,attendance_complete FROM auctions WHERE id=?').get(id) as {status:string}|undefined;
  if(!auction) return null;
  const all=(sql:string)=>db.prepare(sql).all(id);
  const versions=all('SELECT * FROM register_revisions WHERE auction=? ORDER BY version') as any[];
  const history=versions.map((v,i)=>({actor:v.actor,recorded:stamp(v.recorded),reason:v.override_reason,before:values(versions[i-1],i===0?v.auction_status:undefined),after:values(v)})).reverse();
  return {status:auction.status,current:values(versions.at(-1),auction.status),history,attendance:attendance(db,auction,true),
    lots:all(`SELECT lot_number,product_name,category,quantity,uom,start_price,reserve_price,bid_step AS bid_decrement,specifications
      FROM lots WHERE auction_id=? ORDER BY lot_number`),
    bids:all(`SELECT l.lot_number,v.company_name,b.amount,b.created_at FROM bids b JOIN lots l ON l.id=b.lot_id
      JOIN vendors v ON v.id=b.vendor_id WHERE l.auction_id=? ORDER BY b.id DESC`),
    invites:all(`SELECT i.role,v.company_name,i.created_at,i.is_revoked FROM auction_invites i LEFT JOIN vendors v ON v.id=i.vendor_id
      WHERE i.auction_id=? ORDER BY i.created_at DESC`),
    schedule:all('SELECT kind,actor,previous_start,new_start,previous_end,new_end,created_at FROM schedule_history WHERE auction_id=? ORDER BY id DESC'),
    actions:all('SELECT action,minutes,reason,admin_user_id,created_at FROM auction_admin_actions WHERE auction_id=? ORDER BY id DESC'),
    extensions:all('SELECT previous_end,new_end,created_at FROM deadline_extensions WHERE auction_id=? ORDER BY id DESC'),
    amendments:all('SELECT amendment_type,reason,status,requested_by_name,created_at,decided_at FROM tender_amendments WHERE auction_id=? ORDER BY id DESC'),
    repeats:all('SELECT source_id,kind,auction_id FROM auction_repeats WHERE ? IN (auction_id,source_id)')};
}

export function registerRouter(db:DB){
  const router=Router();
  router.use((_req,res,next)=>{res.set('Cache-Control','private, no-store');next();});
  router.get('/',(req,res)=>{
    const q=req.query;
    if (q.auction_type!==undefined && !['','reverse','forward'].includes(String(q.auction_type)))
      return res.status(400).json({error:'Invalid auction type filter.'});
    if(Object.values(q).some(v=>typeof v!=='string')||['from','to'].some(k=>q[k]&&!/^\d{4}-\d\d-\d\d$/.test(String(q[k])))||
      (q.from&&q.to&&String(q.from)>String(q.to))) return res.status(400).json({error:'Check your filters and date range.'});
    const all=db.prepare(summary).all() as any[];
    const companies=new Map<string,string>(),employees=new Map<string,string>();
    const totals={fee:0n,received:0n,outstanding:0n};
    const rows=[];
    const search=String(q.search||'').trim().toLowerCase();
    for(const a of all){
      if(a.org) companies.set(a.org,a.company);
      if(a.employee&&(!q.org||q.org===a.org)) employees.set(a.employee,a.responsible);
      const local=new Date(parseUtcTimestamp(a.scheduled).getTime()+19800000);
      const day=Number.isFinite(local.getTime())?local.toISOString().slice(0,10):'';
      const row={...a,...values(a,a.status),attendance:a.present?'Present':a.complete?'None recorded':'Unknown',
        original:stamp(a.original||a.scheduled),scheduled:stamp(a.scheduled),started:stamp(a.started),
        plannedEnd:stamp(a.plannedEnd),deadline:stamp(a.deadline)};
      if(((q.from||q.to)&&!day)||(q.from&&day<String(q.from))||(q.to&&day>String(q.to))||
        ['auction_type','org','employee','status','attendance','result','assessment','payment'].some(k=>q[k]&&q[k]!==row[k])||
        ![a.title,a.id,a.org,a.company,a.responsible,a.employee,a.tender,a.category].join(' ').toLowerCase().includes(search)) continue;
      rows.push(row);
      totals.fee+=BigInt(a.fee??0);totals.received+=BigInt(a.received??0);
    }
    totals.outstanding=totals.fee-totals.received;
    if(q.export==='xlsx'){
      const columns=['Reference','Title','Company ID','Company','Responsible','Tender','Category','Original start','Scheduled start','Actual start','Close or deadline','Status','Invited','Present','Lots','Bids','Result','Assessment','Payment','Fee INR','Received INR','Outstanding INR','Private remarks','Auction type'];
      const money=(s:string)=>s?BigInt(s.replace('.','')):null;
      const sheet=rows.map(r=>[r.id,r.title,r.org,r.company,r.responsible,r.tender,r.category,r.original,r.scheduled,r.started,r.deadline,r.status,
        String(r.invited),r.complete?String(r.present):r.present+' (incomplete)',String(r.lots),String(r.bids),r.result,r.assessment,r.payment,
        money(r.fee),money(r.received),money(r.outstanding),r.remarks,r.auction_type==='forward'?'Sale':'Purchase']);
      sheet.push(['Filtered totals',...Array(18).fill(''),totals.fee,totals.received,totals.outstanding,'','']);
      return res.attachment('auction-register.xlsx').send(registerWorkbook(columns,sheet));
    }
    const pages=Math.max(1,Math.ceil(rows.length/15)),page=Math.min(pages,Math.max(1,Math.floor(Number(q.page)||1)));
    return res.json({companies:[...companies],employees:[...employees],page,pages,total:rows.length,
      rows:rows.slice((page-1)*15,page*15),fee:amount(totals.fee),received:amount(totals.received),outstanding:amount(totals.outstanding)});
  });
  router.get('/:id',(req,res)=>{
    const result=db.transaction(()=>details(db,req.params.id))();
    return result?res.json(result):res.status(404).json({error:'Auction unavailable.'});
  });
  router.post('/:id',(req,res)=>{
    const {assessment,fee,received,remarks,version}=req.body??{};
    const charge=fee===''?null:paise(fee),paid=paise(received);
    if(!decisions.includes(assessment)||typeof remarks!=='string'||remarks.length>2000||
       !Number.isSafeInteger(version)||version<0||(charge!==null&&!Number.isSafeInteger(charge))||!Number.isSafeInteger(paid))
      return res.status(400).json({error:'Use non-negative INR amounts with up to two decimal places. Enter 0 if nothing was received.'});
    if(paid>(charge??0)) return res.status(400).json({error:'Enter a fee covering the amount received for this auction.'});
    const id=req.params.id;
    const status=db.transaction(()=>{
      const state=db.prepare('SELECT status FROM auctions WHERE id=?').pluck().get(id);
      if(!state) return 404;
      if(state!=='ended'&&state!=='cancelled') return 422;
      const last=db.prepare('SELECT max(version) FROM register_revisions WHERE auction=?').pluck().get(id)??0;
      if(last!==version) return 409;
      const exception=state==='cancelled'||assessment==='Unsuccessful';
      const effective=exception?(charge??0):charge;
      const reason=typeof req.body.overrideReason==='string'?req.body.overrideReason.trim():'';
      const override=exception&&!!effective;
      if(override&&(req.body.override!==true||!reason||reason.length>500)) return 400;
      db.prepare(`INSERT INTO register_revisions(auction,version,actor,recorded,assessment,fee,received,remarks,override_reason,auction_status)
        VALUES(?,?,?,?,?,?,?,?,?,?)`)
        .run(id,version+1,(req as any).adminUser.userId,new Date().toISOString(),assessment,effective,paid,remarks,override?reason:null,state);
      return 200;
    }).immediate();
    if(status===422) return res.status(422).json({error:'Billing is available after completion or cancellation.'});
    if(status===400) return res.status(400).json({error:'Choose Override billing and enter a reason for this fee.'});
    if(status!==200) return res.status(status).json({error:status===409?'Another change was saved. Reload the record before editing.':'Auction unavailable.'});
    return res.json({version:version+1});
  });
  return router;
}
