import { publicBaseUrl } from '../runtime-config.js';
import {createHash,randomBytes} from 'node:crypto';
import type Database from 'better-sqlite3';
import {auditPaymentAction,bankInstructions,canManagePayment,eligiblePayment,PaymentError,paymentBalance,paymentNotices,
  paymentQuote,pendingPayment,revokeQuoteLinks,type FinanceCapability,type PaymentActor} from './payments.js';
import {settingVersion} from './settings-history.js';
import {approvedPaymentDeadline,assertClaimArrangement} from './auction-finance.js';

const digest=(value:string)=>createHash('sha256').update(value).digest('hex');

function financeOrigin() {
  try {
    const origin=new URL(publicBaseUrl());
    if (origin.protocol==='https:'||(origin.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(origin.hostname))) return origin.origin;
  } catch { /* Return the controlled configuration error below. */ }
  throw new PaymentError('Secure finance access is unavailable. Configure the public HTTPS address.',503);
}

export function manageFinanceLink(db:Database.Database,actor:PaymentActor,id:string,revision:number,input:Record<string,unknown>) {
  if (input.action!=='replace'&&input.action!=='revoke') throw new PaymentError('Choose replace or revoke.',400);
  const create=input.action==='replace';
  const days=input.days??30;
  const operation=input.operationId;
  if (typeof operation!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(operation))
    throw new PaymentError('A valid operation reference is required.',400);
  if (create&&(typeof days!=='number'||!Number.isInteger(days)||days<1||days>365))
    throw new PaymentError('Choose an expiry between 1 and 365 days.',400);
  const origin=create?financeOrigin():null;
  return db.transaction(()=>{
    const quote=paymentQuote(db,id,revision,actor.party==='customer'?actor.org:undefined);
    if (!canManagePayment(db,quote,actor)) throw new PaymentError('Billing authority is required.',403);
    if (db.prepare('SELECT 1 FROM billing_audit_events WHERE organization_id=? AND operation_id=?').get(quote.organization_id,operation))
      throw new PaymentError('This finance link action was already recorded. Refresh the payment record.');
    if (create&&(quote.auction_status==='cancelled'||!eligiblePayment(quote,paymentBalance(db,quote).outstanding)))
      throw new PaymentError('This quotation is closed to finance links.');
    if (create) assertClaimArrangement(db,quote);
    const bank=bankInstructions(db);
    const now=Date.now();
    const revoked=revokeQuoteLinks(db,quote,create?'replaced':'revoked',now);
    if (!create&&!revoked) return {link:null,expiresAt:null,notices:[]};
    const secret=create?randomBytes(32).toString('base64url'):null;
    const expiresAt=create?now+Number(days)*86_400_000:null;
    if (secret) db.prepare(`INSERT INTO billing_finance_links(digest,obligation_id,organization_id,quote_revision,
      bank_version,issued_by,issued_at,expires_at) VALUES (?,?,?,?,?,?,?,?)`)
      .run(digest(secret),id,quote.organization_id,revision,bank.version,actor.userId,now,expiresAt);
    auditPaymentAction(db,quote,actor.userId,create?'finance_link_issued':'finance_link_revoked',create?'active':'revoked',
      create?`Bank instruction revision ${bank.version}. Expiry ${new Date(expiresAt!).toISOString()}.`:'Revoked by an authorized user.',operation);
    return {link:secret?`${origin}/finance#${secret}`:null,expiresAt,notices:paymentNotices(db,quote,
      create?'Finance link updated':'Finance link revoked',create?'A finance submission link was issued or replaced.':'An authorized user revoked finance access.',false,true)};
  }).immediate();
}

export function financeCapability(db:Database.Database,authorization:string|undefined,ip:string,submit:boolean) {
  financeOrigin();
  const secret=/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(authorization??'')?.[1];
  const hash=secret?digest(secret):null;
  const now=Date.now();
  const bucket=Math.floor(now/60_000);
  const limit=db.transaction(()=>{
    db.prepare('DELETE FROM billing_finance_rate WHERE bucket<?').run(bucket-3);
    const increment=db.prepare(`INSERT INTO billing_finance_rate VALUES (?,?,1)
      ON CONFLICT(scope,bucket) DO UPDATE SET hits=min(hits+1,1000) RETURNING hits`).pluck();
    const prefix=submit?'write':'read';
    if (Number(increment.get(prefix+':ip:'+digest(ip),bucket))>(submit?25:100)) return true;
    return Boolean(hash&&db.prepare('SELECT 1 FROM billing_finance_links WHERE digest=? AND revoked_at IS NULL AND expires_at>?').get(hash,now)&&
      Number(increment.get(prefix+':link:'+hash,bucket))>(submit?8:35));
  }).immediate();
  if (limit) throw new PaymentError('Too many requests. Try again shortly.',429);
  if (!hash) throw new PaymentError('Finance link unavailable.',404);
  const capability=db.prepare(`SELECT digest,obligation_id,organization_id,quote_revision,bank_version FROM billing_finance_links
    WHERE digest=? AND revoked_at IS NULL AND expires_at>?`).get(hash,now) as FinanceCapability|undefined;
  if (!capability||capability.bank_version!==settingVersion(db,'bank')?.revision) throw new PaymentError('Finance link unavailable.',404);
  const quote=paymentQuote(db,capability.obligation_id,capability.quote_revision,capability.organization_id);
  const balance=paymentBalance(db,quote);
  if (!eligiblePayment(quote,balance.outstanding)) throw new PaymentError('Finance link unavailable.',404);
  try {assertClaimArrangement(db,quote);}
  catch(error) {if (error instanceof PaymentError) throw new PaymentError('Finance link unavailable.',404); throw error;}
  return {capability,view:{reference:quote.reference,version:quote.revision,company:quote.company,
    outstanding:balance.outstanding,dueAt:approvedPaymentDeadline(db,quote),
    bank:bankInstructions(db,capability.bank_version).values,pending:pendingPayment(db,quote)}};
}

/** Part of the already protected receiving-bank update transaction. */
export function notifyBankChange(db:Database.Database,actorId:string,bankVersion:number) {
  const now=Date.now();
  db.prepare(`UPDATE billing_finance_links SET revoked_at=?,revoke_reason='bank instructions updated'
    WHERE revoked_at IS NULL AND bank_version<>?`).run(now,bankVersion);
  const accepted=db.prepare(`SELECT x.obligation_id,x.quote_revision FROM billing_quote_acceptances x
    JOIN billing_quotation_banks b ON b.obligation_id=x.obligation_id AND b.revision=x.quote_revision
    WHERE x.quote_revision=(SELECT max(y.quote_revision) FROM billing_quote_acceptances y WHERE y.obligation_id=x.obligation_id)`)
    .all() as {obligation_id:string;quote_revision:number}[];
  return accepted.flatMap(item=>{
    const quote=paymentQuote(db,item.obligation_id,item.quote_revision);
    if (!eligiblePayment(quote,paymentBalance(db,quote).outstanding)) return [];
    auditPaymentAction(db,quote,actorId,'receiving_bank_changed','instructions_updated',`Receiving instructions revision ${bankVersion}.`);
    return paymentNotices(db,quote,'Receiving bank instructions changed',
      'Review current bank instructions in Payments. Previously shared finance links no longer work.',false,true);
  });
}
