import type Database from 'better-sqlite3';
import { hashPassword, verifyPassword } from '../auth.js';
import { BillingSettingsError, logSettingAction } from './settings-history.js';

const lockMs=15*60_000;
const limit=5;
const validPin=(value:unknown):value is string=>typeof value==='string' && /^\d{6,8}$/.test(value);
type PinRow={pin_hash:string;failures:number;locked_until:number};

function getPin(db:Database.Database,actor:string) {
  return db.prepare('SELECT pin_hash,failures,locked_until FROM billing_admin_pins WHERE actor_id=?').get(actor) as PinRow|undefined;
}

function adminPassword(db:Database.Database,actor:string) {
  const hash=db.prepare("SELECT password_hash FROM platform_users WHERE id=? AND role='admin' AND status='active'").pluck().get(actor);
  if (typeof hash!=='string' || !hash) throw new BillingSettingsError('Admin authentication required.',401);
  return hash;
}

export function pinStatus(db:Database.Database,actor:string,now=Date.now()) {
  const pin=getPin(db,actor);
  return {configured:Boolean(pin),lockedUntil:pin && pin.locked_until>now ? pin.locked_until : null};
}

function locked(until:number) {
  return new BillingSettingsError('Security PIN is temporarily locked. Try again after the time shown.',423,'pin_locked',until);
}

// Return authentication errors so the transaction can commit counters and lockout events.
function checkPin(db:Database.Database,actor:string,value:unknown,now:number):BillingSettingsError|null {
  const pin=getPin(db,actor);
  if (!pin) return new BillingSettingsError('Set up your Security PIN in Billing Security first.',409,'pin_setup_required');
  if (pin.locked_until>now) return locked(pin.locked_until);
  if (validPin(value) && verifyPassword(value,pin.pin_hash)) {
    if (pin.failures || pin.locked_until) db.prepare('UPDATE billing_admin_pins SET failures=0,locked_until=0 WHERE actor_id=?').run(actor);
    return null;
  }
  const failures=(pin.locked_until ? 0 : pin.failures)+1;
  const until=failures>=limit ? now+lockMs : 0;
  db.prepare('UPDATE billing_admin_pins SET failures=?,locked_until=? WHERE actor_id=?').run(failures,until,actor);
  if (until) {
    logSettingAction(db,actor,'pin-lockout');
    return locked(until);
  }
  return new BillingSettingsError('Security PIN was incorrect.',403,'pin_invalid');
}

function confirmPassword(db:Database.Database,actor:string,password:unknown,hash:string,now:number) {
  const attempts=db.prepare('SELECT failures,locked_until FROM billing_pin_password_attempts WHERE actor_id=?').get(actor) as {failures:number;locked_until:number}|undefined;
  if (attempts && attempts.locked_until>now) return new BillingSettingsError('Password confirmation is temporarily locked.',423,'password_locked',attempts.locked_until);
  if (typeof password==='string' && password.length<=1024 && verifyPassword(password,hash)) {
    db.prepare('DELETE FROM billing_pin_password_attempts WHERE actor_id=?').run(actor);
    return null;
  }
  const failures=(attempts && !attempts.locked_until ? attempts.failures : 0)+1;
  const until=failures>=limit ? now+lockMs : 0;
  db.prepare(`INSERT INTO billing_pin_password_attempts(actor_id,failures,locked_until) VALUES (?,?,?)
    ON CONFLICT(actor_id) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until`).run(actor,failures,until);
  if (until) {
    logSettingAction(db,actor,'pin-password-lockout');
    return new BillingSettingsError('Password confirmation is temporarily locked.',423,'password_locked',until);
  }
  return new BillingSettingsError('Admin password confirmation failed.',403,'password_invalid');
}

export function managePin(db:Database.Database,actor:string,input:Record<string,unknown>,now=Date.now()) {
  const {mode,password,currentPin,newPin,confirmPin}=input;
  if (mode!=='setup' && mode!=='change' && mode!=='reset') throw new BillingSettingsError('Select setup, change or reset.');
  if (!validPin(newPin) || newPin!==confirmPin) throw new BillingSettingsError('Enter the same 6–8 digit Security PIN twice.');
  const error=db.transaction(()=>{
    const hash=adminPassword(db,actor);
    const existing=getPin(db,actor);
    if ((mode==='setup')===Boolean(existing)) throw new BillingSettingsError(existing?'A Security PIN already exists.':'Set up the Security PIN first.',409);
    const invalidPassword=confirmPassword(db,actor,password,hash,now);
    if (invalidPassword) return invalidPassword;
    if (mode==='change') {
      const invalidPin=checkPin(db,actor,currentPin,now);
      if (invalidPin) return invalidPin;
    }
    const keepLock=Boolean(existing && existing.locked_until>now);
    db.prepare(`INSERT INTO billing_admin_pins(actor_id,pin_hash,failures,locked_until) VALUES (?,?,?,?)
      ON CONFLICT(actor_id) DO UPDATE SET pin_hash=excluded.pin_hash,failures=excluded.failures,locked_until=excluded.locked_until`)
      .run(actor,hashPassword(newPin),keepLock?limit:0,keepLock?existing!.locked_until:0);
    logSettingAction(db,actor,'pin-'+mode);
    return null;
  }).immediate();
  if (error) throw error;
  return pinStatus(db,actor,now);
}

/** Verify a PIN and perform exactly one bound mutation in the same write transaction. */
export function performProtectedAction<T>(db:Database.Database,actor:string,action:string,record:string,operationId:unknown,pin:unknown,mutate:()=>T,now=Date.now()): T {
  if (typeof operationId!=='string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId))
    throw new BillingSettingsError('A valid confirmation identifier is required.');
  const key=operationId.toLowerCase();
  const outcome=db.transaction(()=>{
    adminPassword(db,actor);
    if (db.prepare('SELECT 1 FROM billing_protected_operations WHERE operation_id=?').get(key))
      throw new BillingSettingsError('This confirmation has already been used. Reload the settings.',409,'confirmation_used');
    const error=checkPin(db,actor,pin,now);
    if (error) return {error} as const;
    const value=mutate();
    db.prepare('INSERT INTO billing_protected_operations(operation_id,actor_id,action,record_id,applied_at) VALUES (?,?,?,?,?)')
      .run(key,actor,action,record,new Date(now).toISOString());
    return {value} as const;
  }).immediate();
  if ('error' in outcome) throw outcome.error;
  return outcome.value;
}
