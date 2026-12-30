import {createHash,randomBytes} from 'node:crypto';
import {Router,type Request,type Response} from 'express';
import type Database from 'better-sqlite3';
import type {Server} from 'socket.io';
import {hashPassword,parseCookies,requireAdminAuth,requireVendorAuth,sessionCookie,validateSession,verifyPassword,type UserSession} from '../auth.js';
import {sendEmail} from '../email-service.js';
import {releaseDisconnectedVendorSeats} from '../sockets/auction-socket.js';
import {isPlaceholderVendorEmail} from '../vendor-onboarding.js';

const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const minute=60_000;
const linkLifetime=30*minute;
const unavailable='This link is invalid or no longer available. Request a new link or contact NexTrade Operations.';
const generic='If this account is eligible, NexTrade will send instructions to its verified email address.';
const assistedReasons=['forgotten_pin','suspected_compromise','supplier_support'];
type Purpose='recover'|'verify_email';
type Vendor={id:string;email:string;company_name:string;password_hash:string;verified:number};
type SecurityRequest=Request&{vendorUser:UserSession;adminUser:UserSession};
type Token={digest:string;vendor_id:string;purpose:Purpose;email:string;expires_at:number};

function eligible(db:Database.Database,key:string,byEmail=false) {
  return db.prepare(`SELECT v.id,v.email,v.company_name,v.password_hash,EXISTS(SELECT 1 FROM vendor_verified_emails e
    WHERE e.vendor_id=v.id AND lower(e.email)=lower(v.email)) AS verified FROM vendors v
    WHERE ${byEmail?'lower(v.email)':'v.id'}=? AND v.status='approved' AND v.approval_revoked=0 AND coalesce(v.password_hash,'')<>''`)
    .get(key) as Vendor|undefined;
}

function maySend(email:string) {
  return !isPlaceholderVendorEmail(email)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function secureOrigin() {
  try {
    const origin=new URL(process.env.APP_BASE_URL||`http://127.0.0.1:${process.env.PORT||3000}`);
    if (origin.protocol==='https:'||(origin.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(origin.hostname))) return origin.origin;
  } catch { /* The caller returns a generic configuration failure. */ }
  return null;
}

function allow(db:Database.Database,scope:string,value:string,limit:number,now:number) {
  const key=digest(scope+'\0'+value);
  return db.transaction(()=>{
    db.prepare('DELETE FROM vendor_security_limits WHERE expires_at<=?').run(now);
    return Boolean(db.prepare(`INSERT INTO vendor_security_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1
      WHERE count<? RETURNING count`).get(key,now+15*minute,limit));
  }).immediate();
}

function event(db:Database.Database,vendorId:string,actor:string|null,type:string,now:number,reason?:string) {
  return Number(db.prepare('INSERT INTO vendor_security_audit(vendor_id,actor_id,event,at,reason) VALUES (?,?,?,?,?)')
    .run(vendorId,actor,type,now,reason??null).lastInsertRowid);
}

function issue(db:Database.Database,vendor:Vendor,purpose:Purpose,now:number,actor:string|null,reason?:string) {
  const raw=randomBytes(32).toString('base64url');
  const hash=digest(raw);
  db.prepare(`INSERT INTO vendor_security_tokens VALUES (?,?,?,?,?) ON CONFLICT(vendor_id,purpose) DO UPDATE SET
    digest=excluded.digest,email=excluded.email,expires_at=excluded.expires_at`).run(hash,vendor.id,purpose,vendor.email,now+linkLifetime);
  const audit=event(db,vendor.id,actor,reason?'admin_recovery_requested':purpose==='recover'?'recovery_requested':'verification_requested',now,reason);
  return {raw,hash,audit};
}

async function deliver(db:Database.Database,vendor:Vendor,purpose:Purpose,origin:string,issued:ReturnType<typeof issue>,send:typeof sendEmail) {
  const subject=purpose==='recover'?'Reset your NexTrade supplier PIN':'Verify your NexTrade supplier email';
  const url=origin+'/vendor/'+(purpose==='recover'?'reset-pin':'verify-recovery-email')+'#'+issued.raw;
  let delivered=false;
  try {
    delivered=(await send({to:vendor.email,subject,confidential:true,html:
      `<p>${subject}. This link expires in 30 minutes and can be used once.</p><p><a href="${url}">${subject}</a></p><p>If you did not request this, contact NexTrade Operations.</p>`})).success;
  } catch { /* Provider details must stay out of recovery logs and responses. */ }
  db.transaction(()=>{
    if (!delivered) db.prepare('DELETE FROM vendor_security_tokens WHERE digest=?').run(issued.hash);
    event(db,vendor.id,null,delivered?'security_link_delivered':'security_link_delivery_failed',Date.now(),String(issued.audit));
  }).immediate();
  return delivered;
}

function replaceCredential(db:Database.Database,vendor:Vendor,pin:string,type:'pin_changed'|'pin_reset',now:number,actor:string|null) {
  const hash=hashPassword(pin);
  const sessions=db.prepare("SELECT session_id FROM user_sessions WHERE role='vendor' AND organization_id=?").pluck().all(vendor.id) as string[];
  db.prepare('UPDATE vendors SET password_hash=? WHERE id=?').run(hash,vendor.id);
  db.prepare("UPDATE platform_users SET password_hash=? WHERE id=? AND role='vendor'").run(hash,'usr_'+vendor.id);
  db.prepare("DELETE FROM user_sessions WHERE role='vendor' AND organization_id=?").run(vendor.id);
  db.prepare('DELETE FROM vendor_security_tokens WHERE vendor_id=?').run(vendor.id);
  const audit=event(db,vendor.id,actor,type,now);
  if (maySend(vendor.email)) db.prepare('INSERT INTO vendor_security_notices(id,email,next_attempt) VALUES (?,?,?)').run(audit,vendor.email,now);
  return sessions;
}

function disconnect(io:Server,sessions:string[],res:Response) {
  const invalid=new Set(sessions);

  for (const socket of io.sockets.sockets.values()) {
    const session=parseCookies(socket.handshake.headers.cookie)['nta_vendor_session'];
    if (session&&invalid.has(session)) {
      socket.emit('vendor_session_invalidated');
      socket.disconnect(true);
    }
  }
  for (const session of invalid) releaseDisconnectedVendorSeats(io,session);
  res.append('Set-Cookie',sessionCookie('nta_vendor_session','',0));
  res.append('Set-Cookie',sessionCookie('nta_vendor_next','',0));
}

function newPin(body:Record<string,unknown>) {
  return typeof body.pin==='string'&&typeof body.confirmPin==='string'&&body.pin===body.confirmPin&&body.pin.trim().length>=6?body.pin.trim():null;
}

export function createVendorSecurityRouter(db:Database.Database,io:Server,send=sendEmail) {
  const router=Router(),vendorAuth=requireVendorAuth(db),adminAuth=requireAdminAuth(db);
  const identity=(req:Request)=>(req as SecurityRequest).vendorUser;
  const limit=(req:Request,scope:string,max:number)=>allow(db,scope,req.ip||req.socket.remoteAddress||'unknown',max,Date.now());
  const validToken=(raw:unknown,purpose:Purpose,now:number)=>{
    if (typeof raw!=='string'||!/^[\w-]{43}$/.test(raw)) return null;
    const token=db.prepare('SELECT * FROM vendor_security_tokens WHERE digest=? AND purpose=? AND expires_at>?')
      .get(digest(raw),purpose,now) as Token|undefined;
    const vendor=token&&eligible(db,token.vendor_id);
    if (!token||!vendor||token.email!==vendor.email||(purpose==='recover'&&!vendor.verified)) return null;
    return {token,vendor};
  };

  router.get('/vendor/security',vendorAuth,(req,res)=>{
    const vendor=eligible(db,identity(req).organizationId!);
    if (!vendor) return res.status(403).json({error:'Supplier security settings are unavailable.'});
    res.json({company:vendor.company_name,email:vendor.email,emailVerified:Boolean(vendor.verified),pinConfigured:true});
  });
  router.post('/vendor/security/change-pin',vendorAuth,(req,res)=>{
    const pin=newPin(req.body??{}),current=req.body?.currentPin;
    if (!pin||typeof current!=='string'||!current) return res.status(400).json({error:'Enter the current PIN and matching new credentials of at least six characters.'});
    const session=identity(req),now=Date.now();
    if (!allow(db,'change-pin',session.organizationId!,8,now)) return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});
    const sessions=db.transaction(()=>{
      if (!validateSession(db,session.sessionId,'vendor')) return null;
      const vendor=eligible(db,session.organizationId!);
      if (!vendor||!verifyPassword(current,vendor.password_hash)||current===pin) return null;
      return replaceCredential(db,vendor,pin,'pin_changed',now,session.userId);
    }).immediate();
    if (!sessions) return res.status(400).json({error:'Check your current PIN and choose a different new PIN.'});
    disconnect(io,sessions,res);
    res.json({success:true});
  });

  router.post('/vendor/security/request-email-verification',vendorAuth,(req,res)=>{
    const session=identity(req),vendor=eligible(db,session.organizationId!),origin=secureOrigin(),now=Date.now();
    if (!vendor||!maySend(vendor.email)||!origin) return res.status(409).json({error:'Your email cannot be verified here. Contact NexTrade Operations.'});
    if (vendor.verified) return res.json({message:'This email is already verified.'});
    if (!allow(db,'verify-email',vendor.id,3,now)) return res.status(429).json({error:'Too many requests. Try again in 15 minutes.'});
    const pending=issue(db,vendor,'verify_email',now,session.userId);
    void deliver(db,vendor,'verify_email',origin,pending,send).catch(()=>{});
    res.json({message:'Check your registered email for verification instructions.'});
  });
  router.post('/vendor/security/verify-email',vendorAuth,(req,res)=>{
    if (!limit(req,'consume-email-origin',30)) return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});
    const session=identity(req),now=Date.now();
    const verified=db.transaction(()=>{
      const record=validToken(req.body?.token,'verify_email',now);
      if (!record||record.vendor.id!==session.organizationId||!validateSession(db,session.sessionId,'vendor')) return false;
      db.prepare('INSERT INTO vendor_verified_emails VALUES (?,?,?) ON CONFLICT(vendor_id) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at')
        .run(record.vendor.id,record.vendor.email,now);
      db.prepare('DELETE FROM vendor_security_tokens WHERE digest=?').run(record.token.digest);
      event(db,record.vendor.id,session.userId,'email_verified',now);
      return true;
    }).immediate();
    if (!verified) return res.status(400).json({error:unavailable});
    res.json({success:true});
  });

  router.post('/vendor/security/recovery', (req,res)=>{
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const origin=secureOrigin(),now=Date.now();
    if (email.length<=254&&maySend(email)&&origin&&limit(req,'recovery-origin',30)&&allow(db,'recovery-email',email,3,now)) {
      const vendor=eligible(db,email,true);
      if (vendor?.verified) {
        const pending=db.transaction(()=>issue(db,vendor,'recover',now,null)).immediate();
        void deliver(db,vendor,'recover',origin,pending,send).catch(()=>{});
      }
    }
    res.json({message:generic});
  });
  router.post('/vendor/security/recovery/check',(req,res)=>{
    if (!limit(req,'recovery-check-origin',60)) return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});
    if (!validToken(req.body?.token,'recover',Date.now())) return res.status(400).json({error:unavailable});
    res.json({valid:true});
  });
  router.post('/vendor/security/recovery/reset',(req,res)=>{
    if (!limit(req,'recovery-reset-origin',30)) return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});
    const pin=newPin(req.body??{}),now=Date.now();
    if (!pin) return res.status(400).json({error:'Enter matching new credentials of at least six characters.'});
    const sessions=db.transaction(()=>{
      const result=validToken(req.body?.token,'recover',now);
      return result?replaceCredential(db,result.vendor,pin,'pin_reset',now,null):null;
    }).immediate();
    if (!sessions) return res.status(400).json({error:unavailable});
    disconnect(io,sessions,res);
    res.json({success:true});
  });

  router.post('/admin/vendors/:id/pin-recovery',adminAuth,async(req,res)=>{
    const reason=req.body?.reason;
    if (!assistedReasons.includes(reason)) return res.status(400).json({error:'Select an approved recovery reason.'});
    const vendor=eligible(db,String(req.params.id)),origin=secureOrigin(),now=Date.now();
    if (!vendor?.verified||!maySend(vendor.email)||!origin) return res.status(409).json({error:'Recovery requires an active supplier with a verified email.'});
    if (!allow(db,'assisted-recovery',vendor.id,3,now)) return res.status(429).json({error:'Too many requests. Try again in 15 minutes.'});
    const actor=(req as SecurityRequest).adminUser.userId;
    const record=db.transaction(()=>{
      const current=eligible(db,vendor.id);
      if (!current?.verified||current.email!==vendor.email) return null;
      return {current,pending:issue(db,current,'recover',now,actor,reason)};
    }).immediate();
    if (!record) return res.status(409).json({error:'The supplier identity changed. Review the current record and try again.'});
    const delivered=await deliver(db,record.current,'recover',origin,record.pending,send);
    res.status(delivered?200:502).json({auditReference:record.pending.audit,delivered,
      message:delivered?'Recovery instructions were sent to the verified supplier email.':'Recovery email could not be delivered. Try again later.'});
  });
  return router;
}

export function startVendorSecurityNotices(db:Database.Database,send=sendEmail) {
  let running=false,stopped=false;
  const pending=db.prepare('SELECT 1 FROM vendor_security_notices WHERE sent_at IS NULL AND next_attempt<=? AND attempts<5 LIMIT 1');
  const timer=setInterval(async()=>{
    if (running) return;
    running=true;
    try {
      const now=Date.now();
      if(!pending.get(now)) return;
      const row=db.transaction(()=>{
        const next=db.prepare(`SELECT n.id,n.email,a.event FROM vendor_security_notices n JOIN vendor_security_audit a ON a.id=n.id
          WHERE n.sent_at IS NULL AND n.next_attempt<=? AND n.attempts<5 ORDER BY n.next_attempt,n.id LIMIT 1`).get(now) as
          {id:number;email:string;event:string}|undefined;
        if (next) db.prepare('UPDATE vendor_security_notices SET attempts=attempts+1,next_attempt=? WHERE id=?').run(now+15*minute,next.id);
        return next;
      }).immediate();
      if (row) {
        const label=row.event==='pin_reset'?'reset':'changed';
        const outcome=await send({to:row.email,subject:`Your NexTrade supplier PIN was ${label}`,confidential:true,
          html:`<p>Your NexTrade supplier PIN was ${label}. Previous sessions were signed out.</p><p>Contact NexTrade Operations if you did not authorize this change.</p>`});
        if (!stopped&&outcome.success) db.prepare('UPDATE vendor_security_notices SET sent_at=? WHERE id=?').run(Date.now(),row.id);
      }
    } catch { /* Persisted attempts permit subsequent delivery without changing credential state. */ }
    finally {running=false;}
  },2000);
  timer.unref();
  return ()=>{stopped=true;clearInterval(timer);};
}
