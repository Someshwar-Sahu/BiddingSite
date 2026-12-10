import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { ProvisioningError } from './customer-provisioning.js';

export type WorkKind = 'tender' | 'auction';
export type ProcurementWork = {id:string; title:string; status:string; kind:WorkKind; responsible_user_id:string|null;
  responsibility_version:number; author_id:string|null; responsible_name:string|null; responsible_status:string|null};

const activeBuyer = `u.role='customer' AND u.status='active' AND u.password_hash<>'' AND NOT EXISTS (
  SELECT 1 FROM customer_registration_credentials c
  WHERE c.user_id=u.id AND c.password_hash IS NOT NULL AND c.verified_at IS NULL)`;

export function responsibilityCandidates(db:Database.Database, companyId:string) {
  return db.prepare(`SELECT u.id,u.full_name,u.email FROM platform_users u WHERE u.organization_id=? AND ${activeBuyer}
    ORDER BY u.full_name,u.email`).all(companyId) as {id:string;full_name:string;email:string}[];
}

export function requireEligibleAssignee(db:Database.Database, companyId:string, employeeId:string) {
  if (!db.prepare(`SELECT 1 FROM platform_users u WHERE u.organization_id=? AND u.id=? AND ${activeBuyer}`).get(companyId,employeeId)) {
    throw new ProvisioningError('Select an active, verified buyer from this company.',409);
  }
}

export function canManageProcurement(employee:{userId:string;managedEmployee?:boolean}|undefined, responsibleId:string|null) {
  return !!employee && (responsibleId ? responsibleId===employee.userId : !employee.managedEmployee);
}

export function responsibleRecipient(db:Database.Database, companyId:string|null, kind:WorkKind, id:string) {
  const table=kind==='tender'?'tender_requests':'auctions';
  const userId=db.prepare(`SELECT u.id FROM ${table} p JOIN platform_users u ON u.id=p.responsible_user_id
    AND u.organization_id=p.customer_org_id WHERE p.id=? AND p.customer_org_id=? AND ${activeBuyer}`).pluck().get(id,companyId);
  return {recipient_org_id:companyId,recipient_user_ids:typeof userId==='string'?[userId]:[], emailRecipients:true};
}

const tenderOpen = "converted_auction_id IS NULL AND status IN ('pending_review','approved')";
const auctionOpen = "status IN ('scheduled','live','extended') AND julianday(current_end)>julianday('now')";

export function openCompanyWork(db:Database.Database, companyId:string) {
  return db.prepare(`WITH open_work AS (
    SELECT t.id AS id,t.title,t.status,'tender' AS kind,t.responsible_user_id,t.responsibility_version,
      t.created_by_user_id AS author_id,u.full_name AS responsible_name,u.status AS responsible_status
    FROM tender_requests t LEFT JOIN platform_users u ON u.id=t.responsible_user_id AND u.organization_id=t.customer_org_id
    WHERE t.customer_org_id=? AND t.converted_auction_id IS NULL AND t.status IN ('pending_review','approved')
    UNION ALL
    SELECT a.id,a.title,a.status,'auction',a.responsible_user_id,a.responsibility_version,
      a.created_by_user_id,u.full_name,u.status
    FROM auctions a LEFT JOIN platform_users u ON u.id=a.responsible_user_id AND u.organization_id=a.customer_org_id
    WHERE a.customer_org_id=? AND a.${auctionOpen}
  ) SELECT work.* FROM open_work work ORDER BY work.kind,work.id`).all(companyId,companyId) as ProcurementWork[];
}

export function responsibilityWorkToken(work:readonly ProcurementWork[]) {
  return createHash('sha256').update(JSON.stringify(work.map(item=>[item.kind,item.id,item.responsibility_version]))).digest('hex');
}

type Assignment = {organizationId:string;kind:WorkKind;recordId:string;actorId:string;employeeId:string;reason:string};

export function recordAssignment(db:Database.Database, assignment:Assignment, previous:string|null, version:number) {
  if (!db.inTransaction) throw new Error('Responsibility history must be recorded in a write transaction.');
  db.prepare(`INSERT INTO procurement_responsibility_history
    (id,organization_id,record_kind,record_id,version,previous_user_id,next_user_id,actor_id,reason)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(randomUUID(),assignment.organizationId,assignment.kind,assignment.recordId,version,
      previous,assignment.employeeId,assignment.actorId,assignment.reason);
}

export function transferResponsibility(db:Database.Database, assignment:Assignment, expectedVersion:number) {
  if (!db.inTransaction) throw new Error('Assignment changes must run in a write transaction.');
  requireEligibleAssignee(db,assignment.organizationId,assignment.employeeId);
  const table=assignment.kind==='tender'?'tender_requests':'auctions';
  const active=assignment.kind==='tender'?tenderOpen:auctionOpen;
  const current=db.prepare(`SELECT id,title,responsible_user_id,responsibility_version,
    (${active}) AS assignable FROM ${table} WHERE id=? AND customer_org_id=?`)
    .get(assignment.recordId,assignment.organizationId) as (Pick<ProcurementWork,'id'|'title'|'responsible_user_id'|'responsibility_version'> & {assignable:number})|undefined;
  if (!current) throw new ProvisioningError('Procurement record not found in this company.',404);
  if (current.responsibility_version!==expectedVersion || !current.assignable) {
    throw new ProvisioningError('This work has changed or is no longer open. Reload the current record.',409);
  }
  if (current.responsible_user_id===assignment.employeeId) throw new ProvisioningError('This employee already has responsibility.',409);
  db.prepare(`UPDATE ${table} SET responsible_user_id=?,responsibility_version=responsibility_version+1 WHERE id=? AND customer_org_id=?`)
    .run(assignment.employeeId,assignment.recordId,assignment.organizationId);
  recordAssignment(db,assignment,current.responsible_user_id,expectedVersion+1);
  return current;
}
