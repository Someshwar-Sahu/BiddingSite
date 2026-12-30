import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { sendEmail } from './email-service.js';

type EmailJob = {notification_id:string;organization_id:string;user_id:string;attempts:number;title:string;message:string;target_url:string|null};
const htmlEntities:Record<string,string>={
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
};
const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>htmlEntities[char]);

export async function deliverNextNotificationEmail(db:Database.Database, send:typeof sendEmail=sendEmail) {
  const claimId=randomUUID();
  const now=Date.now();
  const job=db.transaction(()=>{
    const pending=db.prepare(`SELECT q.notification_id,q.organization_id,q.user_id,q.attempts,n.title,n.message,n.target_url
      FROM notification_email_outbox q JOIN notifications n ON n.id=q.notification_id
      WHERE q.sent_at IS NULL AND q.cancelled_at IS NULL AND q.next_attempt<=?
      ORDER BY q.next_attempt,q.rowid LIMIT 1`).get(now) as EmailJob|undefined;
    if (!pending) return;
    db.prepare(`UPDATE notification_email_outbox SET claim_id=?,next_attempt=?,attempts=attempts+1
      WHERE notification_id=? AND organization_id=? AND user_id=?`)
      .run(claimId,now+5*60_000,pending.notification_id,pending.organization_id,pending.user_id);
    return pending;
  }).immediate();
  if (!job) return false;

  const key=[job.notification_id,job.organization_id,job.user_id,claimId];
  const address=db.prepare(`SELECT u.email FROM platform_users u JOIN notifications n ON n.id=? AND n.recipient_org_id=u.organization_id
    WHERE u.organization_id=? AND u.id=? AND u.role='customer' AND u.status='active' AND u.password_hash<>''
      AND (n.targeted=0 OR EXISTS (SELECT 1 FROM notification_recipients r WHERE r.notification_id=n.id
        AND r.organization_id=u.organization_id AND r.user_id=u.id))`).pluck().get(job.notification_id,job.organization_id,job.user_id);
  const match='WHERE notification_id=? AND organization_id=? AND user_id=? AND claim_id=?';
  if (typeof address!=='string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
    db.prepare(`UPDATE notification_email_outbox SET cancelled_at=?,claim_id=NULL ${match}`).run(new Date().toISOString(),...key);
    return true;
  }

  let link='';
  if (job.target_url?.startsWith('/customer/') && process.env.APP_BASE_URL) {
    link=`<p><a href="${escapeHtml(process.env.APP_BASE_URL.replace(/\/+$/,'')+job.target_url)}">Open NexTrade</a></p>`;
  }
  const sent=await send({to:address,subject:job.title.replace(/[\r\n]+/g,' '),html:`<p>${escapeHtml(job.message)}</p>${link}`})
    .then(result=>result.success,()=>false);
  if (!db.open) return true;
  if (sent) db.prepare(`UPDATE notification_email_outbox SET sent_at=?,claim_id=NULL ${match}`).run(new Date().toISOString(),...key);
  else db.prepare(`UPDATE notification_email_outbox SET next_attempt=?,claim_id=NULL ${match}`)
    .run(Date.now()+Math.min(3600_000,30_000*2**Math.min(job.attempts,7)),...key);
  return true;
}

export function startNotificationEmails(db:Database.Database) {
  if (!(process.env.SMTP_USER && process.env.SMTP_PASS) && !process.env.RESEND_API_KEY) return () => {};
  let running=false;
  const pending=db.prepare('SELECT 1 FROM notification_email_outbox WHERE sent_at IS NULL AND cancelled_at IS NULL AND next_attempt<=? LIMIT 1');
  const interval=setInterval(()=>{
    if (!db.open) {clearInterval(interval);return;}
    if (running) return;
    running=true;
    void Promise.resolve().then(()=>db.open && pending.get(Date.now()) ? deliverNextNotificationEmail(db) : false)
      .catch(()=>console.warn('Notification email delivery will retry.'))
      .finally(()=>{running=false;});
  },5000);
  interval.unref();
  return () => clearInterval(interval);
}
