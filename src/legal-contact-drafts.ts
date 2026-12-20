import type Database from 'better-sqlite3';
import {BillingSettingsError} from './billing/settings-history.js';
import {safeVersion,settingsObject,settingText} from './billing/settings-values.js';

const fields={tradeName:150,legalName:200,constitution:180,address:800,supportEmail:254,privacyEmail:254,grievanceName:150,grievanceEmail:254,grievancePhone:35};
const defaults={tradeName:'NexTrade Auctions',legalName:'',constitution:'Independently operated, non-incorporated platform',address:'',supportEmail:'',privacyEmail:'',grievanceName:'',grievanceEmail:'',grievancePhone:''};

export function migrateLegalContactDrafts(db:Database.Database) {
  if (!db.inTransaction) throw new Error('Legal contact migration requires the startup transaction.');
  db.exec(`CREATE TABLE IF NOT EXISTS legal_contact_draft_versions (
    revision INTEGER PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES platform_users(id), recorded_at TEXT NOT NULL,
    document TEXT NOT NULL CHECK(json_valid(document))
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS legal_contact_drafts_no_update BEFORE UPDATE ON legal_contact_draft_versions
    BEGIN SELECT RAISE(ABORT,'Legal contact draft history is immutable'); END;
  CREATE TRIGGER IF NOT EXISTS legal_contact_drafts_no_delete BEFORE DELETE ON legal_contact_draft_versions
    BEGIN SELECT RAISE(ABORT,'Legal contact draft history is immutable'); END;`);
}

export function legalContactDraft(db:Database.Database) {
  const row=db.prepare('SELECT revision,document FROM legal_contact_draft_versions ORDER BY revision DESC LIMIT 1').get() as {revision:number;document:string}|undefined;
  return {revision:row?.revision??0,values:row?JSON.parse(row.document) as typeof defaults:defaults};
}

export function saveLegalContactDraft(db:Database.Database,actor:string,input:unknown) {
  const body=settingsObject(input);
  const expected=safeVersion(body.expectedRevision);
  const supplied=settingsObject(body.values);
  if (Object.keys(supplied).some(key=>!Object.prototype.hasOwnProperty.call(fields,key))) throw new BillingSettingsError('Unknown legal contact field.');
  const values=Object.fromEntries(Object.entries(fields).map(([key,max])=>[key,settingText(supplied[key],key,max,true,key==='address')]));
  for(const key of ['supportEmail','privacyEmail','grievanceEmail']) {
    if(values[key]&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values[key])) throw new BillingSettingsError('Enter a valid public contact email address.');
  }
  if(values.grievancePhone&&!/^\+?[\d ()-]{6,35}$/.test(values.grievancePhone)) throw new BillingSettingsError('Enter a valid public grievance telephone number.');
  return db.transaction(()=>{
    const current=legalContactDraft(db);
    if(current.revision!==expected) throw new BillingSettingsError('These settings changed. Reload before saving.',409,'stale_settings');
    const document=JSON.stringify(values);
    if(JSON.stringify(current.values)!==document) db.prepare('INSERT INTO legal_contact_draft_versions(actor_id,recorded_at,document) VALUES (?,?,?)').run(actor,new Date().toISOString(),document);
    return legalContactDraft(db);
  }).immediate();
}
