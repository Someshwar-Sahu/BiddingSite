import type Database from 'better-sqlite3';

export type SettingKind = 'business'|'bank'|'policy'|'company-profile'|'company-policy'|'contacts';
export type JsonRecord = Record<string, unknown>;
type VersionRow = {revision:number; actor_id:string; recorded_at:string; reason:string; document:string; logo_digest:string|null};

export class BillingSettingsError extends Error {
  constructor(message: string, readonly status=400, readonly code?:string, readonly lockedUntil?:number) { super(message); }
}

export function settingVersion(db:Database.Database, kind:SettingKind, org:string|null=null): VersionRow|undefined {
  return db.prepare('SELECT revision,actor_id,recorded_at,reason,document,logo_digest FROM billing_setting_versions WHERE kind=? AND organization_id IS ? ORDER BY revision DESC LIMIT 1')
    .get(kind,org) as VersionRow|undefined;
}

export function settingView(row:VersionRow|undefined) {
  if (!row) return {revision:0,values:null,logoDigest:null};
  return {revision:row.revision, values:JSON.parse(row.document) as JsonRecord, logoDigest:row.logo_digest};
}

export function logSettingAction(db:Database.Database, actor:string, action:string, org:string|null=null, next:number|null=null, previous:number|null=null) {
  db.prepare('INSERT INTO billing_settings_audit(actor_id,organization_id,action,revision,previous_revision,recorded_at) VALUES (?,?,?,?,?,?)')
    .run(actor,org,action,next,previous,new Date().toISOString());
}

export function writeSetting(db:Database.Database, kind:SettingKind, org:string|null, actor:string, expected:number, document:JsonRecord, reason:string, logoDigest:string|null=null) {
  if (!db.inTransaction) throw new Error('Billing settings writes require a transaction.');
  const prior=settingVersion(db,kind,org);
  if ((prior?.revision??0)!==expected) throw new BillingSettingsError('These settings changed. Reload before saving.',409,'stale_settings');
  const json=JSON.stringify(document);
  if (prior && prior.document===json && prior.logo_digest===logoDigest) return settingView(prior);
  const revision=Number(db.prepare(`INSERT INTO billing_setting_versions(kind,organization_id,actor_id,recorded_at,reason,document,logo_digest)
    VALUES (?,?,?,?,?,?,?)`).run(kind,org,actor,new Date().toISOString(),reason,json,logoDigest).lastInsertRowid);
  logSettingAction(db,actor,kind,org,revision,prior?.revision??null);
  return settingView(settingVersion(db,kind,org));
}
