import type Database from 'better-sqlite3';
import {responsibilityCandidates} from '../responsibility.js';
import {persistNotification} from '../notifications.js';
import {BillingSettingsError,settingVersion,writeSetting} from './settings-history.js';

export function effectiveBillingContacts(db:Database.Database,org:string) {
  const designated=new Set(db.prepare('SELECT user_id FROM billing_contact_memberships WHERE organization_id=?').pluck().all(org) as string[]);
  return responsibilityCandidates(db,org).filter(employee=>designated.has(employee.id));
}

export function canActAsBillingContact(db:Database.Database,org:string,user:string) {
  return effectiveBillingContacts(db,org).some(employee=>employee.id===user);
}

function assignedIds(db:Database.Database,org:string) {
  return db.prepare('SELECT user_id FROM billing_contact_memberships WHERE organization_id=? ORDER BY user_id').pluck().all(org) as string[];
}

export function updateBillingContacts(db:Database.Database,org:string,actor:string,expected:number,input:unknown,reason:string) {
  if (!Array.isArray(input) || input.some(id=>typeof id!=='string' || !id || id.length>200) || new Set(input).size!==input.length)
    throw new BillingSettingsError('Select distinct billing contacts from this company.');
  const candidates=new Set(responsibilityCandidates(db,org).map(employee=>employee.id));
  if (input.some(id=>!candidates.has(id))) throw new BillingSettingsError('A selected employee is no longer eligible in this company.',409);
  const next=(input as string[]).slice().sort();
  const prior=assignedIds(db,org);
  const current=writeSetting(db,'contacts',org,actor,expected,{employeeIds:next},reason);
  const removed=prior.filter(id=>!next.includes(id));
  const added=next.filter(id=>!prior.includes(id));
  for (const id of removed) db.prepare('DELETE FROM billing_contact_memberships WHERE organization_id=? AND user_id=?').run(org,id);
  for (const id of added) db.prepare('INSERT INTO billing_contact_memberships VALUES (?,?,?)').run(org,id,current.revision);
  const notices=[];
  if (added.length) notices.push(persistNotification(db,{recipient_role:'customer',recipient_org_id:org,recipient_user_ids:added,
    emailRecipients:true,type:'billing_contact_changed',title:'Billing authority granted',
    message:'NexTrade Operations recorded your designation as an authorized billing contact for your company.'}));
  if (removed.length) notices.push(persistNotification(db,{recipient_role:'customer',recipient_org_id:org,recipient_user_ids:removed,
    emailRecipients:true,type:'billing_contact_changed',title:'Billing authority removed',
    message:'NexTrade Operations removed your designation as an authorized billing contact for your company.'}));
  return {current,notices};
}

export function revokeBillingContactForDeparture(db:Database.Database,org:string,employee:string,actor:string) {
  const prior=assignedIds(db,org);
  if (!prior.includes(employee)) return;
  const expected=settingVersion(db,'contacts',org)?.revision??0;
  writeSetting(db,'contacts',org,actor,expected,{employeeIds:prior.filter(id=>id!==employee)},
    'Billing authority revoked when the employee account was deactivated.');
  db.prepare('DELETE FROM billing_contact_memberships WHERE organization_id=? AND user_id=?').run(org,employee);
}
