import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import type {Router} from 'express';
import {parseUtcTimestamp} from './auction-repository.js';

type DB=Database.Database;
export function publicProbeUrl() {
  if(process.env.NEXTRADE_TUNNEL==='off') return null;
  try {
    const u=new URL(process.env.APP_BASE_URL || '');
    if(u.protocol!=='https:' || u.username || u.password || /^(localhost|127\.|\[::1\])/.test(u.hostname)) return null;
    return new URL('/api/availability',u.origin);
  } catch {return null;}
}

export function recordAccess(db:DB,source:'manual'|'probe',down:boolean,actor:string,now=Date.now()){
  return db.transaction(()=>{
    const stamp=new Date(now).toISOString();
    if(down) return db.prepare('INSERT OR IGNORE INTO access_interruptions(source,started,reported_by) VALUES (?,?,?)')
      .run(source,stamp,actor).changes;
    return db.prepare('UPDATE access_interruptions SET recovered=?,resolved_by=? WHERE source=? AND recovered IS NULL')
      .run(stamp,actor,source).changes;
  }).immediate();
}

export function accessSummary(db:DB){
  return {
    enabled:!!publicProbeUrl(),
    active:db.prepare('SELECT source,started FROM access_interruptions WHERE recovered IS NULL').all(),
    history:db.prepare('SELECT source,started,recovered FROM access_interruptions ORDER BY id DESC LIMIT 10').all(),
  };
}
export function accessControls(router:Router,db:DB){
  router.post('/access-interruption',(req,res)=>{
    if(typeof req.body?.interrupted!=='boolean') return res.status(400).json({error:'Choose report or resolve.'});
    recordAccess(db,'manual',req.body.interrupted,(req as any).adminUser.userId);
    res.json(accessSummary(db));
  });
}

// A local request to the public origin only describes what this host observed.
export async function probeAccess(db:DB,endpoint:URL,request:typeof fetch=fetch){
  const url=new URL(endpoint);
  const check=randomUUID();
  url.searchParams.set('check',check);
  const started=Date.now();
  let ok=false;
  try{
    const res=await request(url,{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(6000),
      headers:{'ngrok-skip-browser-warning':'true'}});
    ok=res.status===204 && res.headers.get('x-nextrade-check')===check;
    await res.body?.cancel();
  }catch { /* Record a suspected interruption, never infer bidder attendance. */ }
  if(db.open) recordAccess(db,'probe',!ok,'system',ok?Date.now():started);
}

export function monitorAccess(db:DB) {
  const endpoint=publicProbeUrl();
  const boot=Date.now();
  // A deadline passed while the host was stopped. The interruption onset is unknown.
  for(const a of db.prepare("SELECT id,current_end FROM auctions WHERE status IN ('live','extended')").all() as any[]){
    if(parseUtcTimestamp(a.current_end).getTime()<=boot)
      db.prepare('INSERT OR IGNORE INTO missed_closures(auction_id,observed) VALUES (?,?)').run(a.id,new Date(boot).toISOString());
  }
  if(!endpoint) return ()=>{};
  let busy=false,stopped=false;
  const poll=async()=>{
    if(stopped || !db.open || busy) return;
    if(!db.prepare(`SELECT 1 FROM auctions WHERE status IN ('live','extended') OR
      (status='scheduled' AND reschedule_required=0 AND julianday(scheduled_start)<=julianday('now','+15 minutes')) LIMIT 1`).get()
      && !db.prepare("SELECT 1 FROM access_interruptions WHERE source='probe' AND recovered IS NULL").get()) return;
    busy=true;
    try { await probeAccess(db,endpoint); } finally {busy=false;}
  };
  const tick=()=>void poll().catch(()=>console.warn('Unable to record the public access check.'));
  tick();
  const timer=setInterval(tick,30000);
  timer.unref();
  return ()=>{stopped=true;clearInterval(timer)};
}
