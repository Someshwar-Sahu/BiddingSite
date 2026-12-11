import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import type Database from 'better-sqlite3';
import type { Server } from 'socket.io';
import { parseCookies } from './auth.js';
import { activationUrl, fields, ProvisioningError, textField } from './customer-provisioning.js';
import { generateMagicToken } from './magic-link.js';
import { sendCustomerActivationEmail } from './email-service.js';
import { openCompanyWork as companyWork,responsibilityCandidates,responsibilityWorkToken,transferResponsibility,
  type ProcurementWork, type WorkKind } from './responsibility.js';
import { persistNotification,publishNotification } from './notifications.js';
import { revokeBillingContactForDeparture } from './billing/billing-contacts.js';

type WorkTransfer={employeeId:string;workToken:string};
const deactivationStates=['active','pending_activation','pending_registration'];

function companyOperators(db: Database.Database, companyId: string) {
  // Current tender and amendment guards allow unmanaged buyers to act on company work.
  return new Set(db.prepare(`SELECT id FROM platform_users WHERE organization_id=? AND role='customer'
    AND status='active' AND managed_employee=0 AND password_hash<>''`).pluck().all(companyId) as string[]);
}

function deactivationBlock(work: ProcurementWork[], operators: Set<string>, employeeId: string) {
  if (work.some(item=>item.responsible_user_id===employeeId))
    return 'This employee has outstanding individual work. Resolve it before normal deactivation.';
  if (operators.size===1 && operators.has(employeeId) && work.some(item=>!item.responsible_user_id))
    return 'This employee is the last active buyer authorized to manage unassigned company work.';
  return null;
}

function assignmentNotice(db:Database.Database,companyId:string,kind:WorkKind,id:string,previous:string|null,next:string,version:number) {
  const target=kind==='tender'?`/customer/dashboard?inspectRequest=${encodeURIComponent(id)}`:`/customer/auctions/${encodeURIComponent(id)}`;
  return persistNotification(db,{recipient_role:'customer',recipient_org_id:companyId,
    recipient_user_ids:previous?[previous,next]:[next],emailRecipients:true,
    dedupeKey:JSON.stringify(['responsibility',companyId,kind,id,version]),
    title:'Procurement responsibility updated',message:`NexTrade Operations updated responsibility for this ${kind}.`,
    type:kind==='tender'?'tender_request_revised':'amendment_decision',reference_id:id,target_url:target});
}

function transferInput(employee:unknown,token:unknown):WorkTransfer|undefined {
  if (employee===undefined && token===undefined) return;
  if (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) throw new ProvisioningError('Reload the current responsibilities before confirming a transfer.');
  return {employeeId:textField(employee,'replacement employee',200),workToken:token};
}

function transferOutstanding(db:Database.Database, companyId:string, employeeId:string, actor:string,reason:string,transfer:WorkTransfer) {
  const work=companyWork(db,companyId).filter(item=>item.responsible_user_id===employeeId);
  if (!work.length || responsibilityWorkToken(work)!==transfer.workToken) {
    throw new ProvisioningError('Outstanding work changed. Reload this employee before transferring responsibility.',409);
  }
  return work.map(item=>{
    transferResponsibility(db,{organizationId:companyId,kind:item.kind,recordId:item.id,actorId:actor,
      employeeId:transfer.employeeId,reason},item.responsibility_version);
    return assignmentNotice(db,companyId,item.kind,item.id,employeeId,transfer.employeeId,item.responsibility_version+1);
  });
}

function reactivationStatus(db: Database.Database, companyId: string, employeeId: string) {
  const previous=db.prepare(`SELECT previous_status FROM employee_access_history WHERE organization_id=? AND employee_id=?
    AND action IN ('deactivate','emergency_deactivate') ORDER BY rowid DESC LIMIT 1`).pluck().get(companyId,employeeId);
  return typeof previous==='string' && deactivationStates.includes(previous)?previous:undefined;
}

export function revokeEmployeeAccess(db: Database.Database, io: Server|undefined, companyId: string, employeeId: string,
  actor: string, reason: string, emergency: boolean, transfer?:WorkTransfer) {
  const {sessions,pending}=db.transaction(()=>{
    const employee=member(db,companyId,employeeId);
    if (!deactivationStates.includes(employee.status)) throw new ProvisioningError('This account cannot be deactivated in its current state.',409);
    const pending=transfer && !emergency?transferOutstanding(db,companyId,employeeId,actor,reason,transfer):[];
    if (!emergency) {
      const blocked=deactivationBlock(companyWork(db,companyId),companyOperators(db,companyId),employeeId);
      if (blocked) throw new ProvisioningError(blocked,409);
    }
    const tokens=db.prepare("SELECT session_id FROM user_sessions WHERE user_id=? AND role='customer'").pluck().all(employeeId) as string[];
    db.prepare("DELETE FROM user_sessions WHERE user_id=? AND role='customer'").run(employeeId);
    db.prepare(`UPDATE notification_email_outbox SET cancelled_at=?,claim_id=NULL
      WHERE organization_id=? AND user_id=? AND sent_at IS NULL AND cancelled_at IS NULL`)
      .run(new Date().toISOString(),companyId,employeeId);
    db.prepare('DELETE FROM customer_registration_sessions WHERE request_id IN (SELECT request_id FROM customer_registration_credentials WHERE user_id=?)').run(employeeId);
    db.prepare(`UPDATE platform_users SET status='deactivated',activation_token=NULL,activation_token_expires_at=NULL
      WHERE id=?`).run(employeeId);
    revokeBillingContactForDeparture(db,companyId,employeeId,actor);
    if (employee.email.toLowerCase()===employee.company_email?.toLowerCase()) {
      db.prepare('UPDATE organizations SET setup_token=NULL,setup_token_expires_at=NULL WHERE id=?').run(companyId);
    }
    audit(db,companyId,employeeId,actor,emergency?'emergency_deactivate':'deactivate',reason,employee.status);
    return {sessions:new Set(tokens),pending};
  }).immediate();
  for (const socket of io?.sockets.sockets.values() ?? []) {
    const cookie=parseCookies(socket.handshake.headers.cookie)['nta_customer_session'];
    const bearer=socket.handshake.headers.authorization?.replace(/^Bearer /,'');
    if (sessions.has(cookie) || (bearer && sessions.has(bearer))) socket.disconnect(true);
  }
  for (const notice of pending) publishNotification(io??null,notice);
}

function member(db: Database.Database, companyId: string, employeeId: string) {
  const row=db.prepare(`SELECT u.id,u.email,u.full_name,u.status,o.name AS company_name,o.email AS company_email
    FROM platform_users u JOIN organizations o ON o.id=u.organization_id
    WHERE u.id=? AND u.organization_id=? AND u.role='customer'`).get(employeeId,companyId) as
    {id:string;email:string;full_name:string;status:string;company_name:string;company_email:string|null}|undefined;
  if (!row) throw new ProvisioningError('Employee not found in this company.',404);
  return row;
}

function audit(db: Database.Database, companyId: string, employeeId: string, actor: string,
  action: string, reason: string, previous: string) {
  db.prepare(`INSERT INTO employee_access_history (id,organization_id,employee_id,actor_id,action,reason,previous_status)
    VALUES (?,?,?,?,?,?,?)`).run(randomUUID(),companyId,employeeId,actor,action,reason,previous);
}

function accountActivity(db: Database.Database, companyId: string, employeeId: string, limit: number, offset: number) {
  const total=db.prepare('SELECT COUNT(*) FROM employee_access_history WHERE organization_id=? AND employee_id=?')
    .pluck().get(companyId,employeeId) as number;
  const entries=db.prepare(`SELECT h.id,h.actor_id,h.action,h.reason,h.created_at,NULLIF(TRIM(u.full_name),'') AS actor_name
    FROM employee_access_history h LEFT JOIN platform_users u ON u.id=h.actor_id
      AND (u.role='admin' OR (u.role='customer' AND u.organization_id=h.organization_id))
    WHERE h.organization_id=? AND h.employee_id=? ORDER BY h.created_at DESC,h.rowid DESC LIMIT ? OFFSET ?`)
    .all(companyId,employeeId,limit,offset);
  return {entries,total};
}

export function createEmployeeAccessRouter(db: Database.Database, io?: Server) {
  const router=Router();
  const actor=(req: Request)=>(req as Request & {adminUser:{userId:string}}).adminUser.userId;
  function route(work: (req:Request)=>unknown|Promise<unknown>) {
    return async (req:Request,res:import('express').Response)=>{
      try { res.json(await work(req)); }
      catch(error) {
        res.status(error instanceof ProvisioningError?error.status:500)
          .json({error:error instanceof ProvisioningError?error.message:'Unable to complete this employee operation.'});
      }
    };
  }
  const base='/companies/:id/employees';
  router.get(base,route(req=>{
    const id=String(req.params.id);
    const company=db.prepare('SELECT id,name,gstin FROM organizations WHERE id=?').get(id);
    if (!company) throw new ProvisioningError('Company not found.',404);
    const work=companyWork(db,id);
    const operators=companyOperators(db,id);
    const employees=db.prepare(`SELECT u.id,u.full_name,u.email,u.phone,u.status,u.created_at,c.verified_at,
      CASE WHEN u.status='pending_activation' THEN 1 ELSE 0 END AS can_rotate_activation
      FROM platform_users u LEFT JOIN customer_registration_credentials c ON c.user_id=u.id
      WHERE u.organization_id=? AND u.role='customer' ORDER BY u.full_name,u.email`).all(id) as {id:string;status:string}[];
    return {company,total:employees.length,unassigned_work:work.filter(item=>!item.responsible_user_id || item.responsible_status!=='active'),
      eligible_company_buyers:operators.size,employees:employees.map(employee=>({...employee,
        outstanding_count:work.filter(item=>item.responsible_user_id===employee.id).length,
        can_deactivate:deactivationStates.includes(employee.status),
        can_reactivate:employee.status==='deactivated' && Boolean(reactivationStatus(db,id,employee.id)),
      }))};
  }));
  router.get(base+'/:employeeId/work',route(req=>{
    const companyId=String(req.params.id), id=String(req.params.employeeId);
    member(db,companyId,id);
    const work=companyWork(db,companyId);
    const assigned=work.filter(item=>item.responsible_user_id===id);
    const other=work.filter(item=>item.responsible_user_id!==id);
    const activity=accountActivity(db,companyId,id,3,0);
    const candidates=responsibilityCandidates(db,companyId).filter(user=>user.id!==id);
    return {work:assigned,work_token:responsibilityWorkToken(assigned),transfer_candidates:candidates,
      normal_deactivation_block:deactivationBlock(other,companyOperators(db,companyId),id) ||
        (assigned.length && !candidates.length?'No eligible replacement is available for this employee’s outstanding work.':null),
      history:activity.entries,history_total:activity.total};
  }));
  router.get('/companies/:id/responsibility-candidates',route(req=>({employees:responsibilityCandidates(db,String(req.params.id))})));
  router.get('/companies/:id/responsibility-history',route(req=>{
    const rawPage=req.query.page??'1';
    if (typeof rawPage!=='string'||!/^[1-9]\d{0,7}$/.test(rawPage)) throw new ProvisioningError('Select a valid history page.');
    const companyId=String(req.params.id),page=Number(rawPage),pageSize=10;
    const total=db.prepare('SELECT COUNT(*) FROM procurement_responsibility_history WHERE organization_id=?').pluck().get(companyId);
    const entries=db.prepare(`SELECT h.*,p.full_name AS previous_name,n.full_name AS next_name,a.full_name AS actor_name
      FROM procurement_responsibility_history h
      LEFT JOIN platform_users p ON p.id=h.previous_user_id AND p.organization_id=h.organization_id
      LEFT JOIN platform_users n ON n.id=h.next_user_id AND n.organization_id=h.organization_id
      LEFT JOIN platform_users a ON a.id=h.actor_id AND (a.organization_id=h.organization_id OR a.role='admin')
      WHERE h.organization_id=? ORDER BY h.created_at DESC,h.rowid DESC LIMIT ? OFFSET ?`).all(companyId,pageSize,(page-1)*pageSize);
    return {entries,total,page,pageSize};
  }));
  router.post('/companies/:id/responsibilities/:kind/:recordId',route(req=>{
    const companyId=String(req.params.id),kind=String(req.params.kind),recordId=String(req.params.recordId);
    const input=fields(req.body,['employee_id','expected_version','reason','confirmed']);
    if (kind!=='tender' && kind!=='auction') throw new ProvisioningError('Select a valid procurement record.');
    if (input.confirmed!==true || typeof input.expected_version!=='number' || !Number.isSafeInteger(input.expected_version) || input.expected_version<0) {
      throw new ProvisioningError('Confirm the assignment after reviewing the current record.');
    }
    const employeeId=textField(input.employee_id,'responsible employee',200),reason=textField(input.reason,'reason',500);
    const expectedVersion=input.expected_version;
    const notice=db.transaction(()=>{
      const target=transferResponsibility(db,{organizationId:companyId,kind,recordId,employeeId,actorId:actor(req),reason},expectedVersion);
      return assignmentNotice(db,companyId,kind,recordId,target.responsible_user_id,employeeId,expectedVersion+1);
    }).immediate();
    publishNotification(io??null,notice);
    return {success:true};
  }));
  router.post(base+'/:employeeId/work/transfer',route(req=>{
    const companyId=String(req.params.id),id=String(req.params.employeeId);
    const input=fields(req.body,['replacement_id','work_token','reason','confirmed']);
    const transfer=transferInput(input.replacement_id,input.work_token);
    if (!transfer || input.confirmed!==true) throw new ProvisioningError('Confirm the outstanding work transfer.');
    const reason=textField(input.reason,'reason',500);
    const pending=db.transaction(()=>{
      member(db,companyId,id);
      return transferOutstanding(db,companyId,id,actor(req),reason,transfer);
    }).immediate();
    for (const notice of pending) publishNotification(io??null,notice);
    return {success:true};
  }));
  router.get(base+'/:employeeId/activity',route(req=>{
    const companyId=String(req.params.id), id=String(req.params.employeeId);
    member(db,companyId,id);
    const rawPage=req.query.page??'1';
    if (typeof rawPage!=='string' || !/^[1-9]\d{0,7}$/.test(rawPage))
      throw new ProvisioningError('Select a valid activity page.');
    const page=Number(rawPage);
    const pageSize=10;
    return {...accountActivity(db,companyId,id,pageSize,(page-1)*pageSize),page,pageSize};
  }));
  router.post(base+'/:employeeId/access',route(req=>{
    const companyId=String(req.params.id), id=String(req.params.employeeId);
    const input=fields(req.body,['action','reason','confirmed','replacement_id','work_token']);
    const reason=textField(input.reason,'reason',500);
    if (input.confirmed!==true) throw new ProvisioningError('Confirm this account access change.');
    const transfer=transferInput(input.replacement_id,input.work_token);
    if (transfer && input.action!=='deactivate') throw new ProvisioningError('Use normal deactivation to combine account removal with a transfer.');
    if (input.action==='deactivate' || input.action==='emergency_deactivate') {
      revokeEmployeeAccess(db,io,companyId,id,actor(req),reason,input.action==='emergency_deactivate',transfer);
    } else if (input.action==='reactivate') {
      db.transaction(()=>{
        const employee=member(db,companyId,id);
        if (employee.status!=='deactivated') throw new ProvisioningError('Only deactivated employees can be reactivated.',409);
        const previous=reactivationStatus(db,companyId,id);
        if (!previous)
          throw new ProvisioningError('This employee is not eligible for reactivation.',409);
        db.prepare('UPDATE platform_users SET status=? WHERE id=?').run(previous,id);
        audit(db,companyId,id,actor(req),'reactivate',reason,employee.status);
      }).immediate();
    } else throw new ProvisioningError('Choose an employee access action.');
    return {success:true};
  }));
  router.post(base+'/:employeeId/activation-link',route(async req=>{
    const companyId=String(req.params.id), id=String(req.params.employeeId);
    const input=fields(req.body,['send_email']);
    const {employee,token}=db.transaction(()=>{
      const employee=member(db,companyId,id);
      if (employee.status!=='pending_activation') throw new ProvisioningError('Only invited employees awaiting activation can use an activation link.',409);
      const token='ctok_'+generateMagicToken();
      db.prepare('UPDATE platform_users SET activation_token=?,activation_token_expires_at=? WHERE id=?')
        .run(token,new Date(Date.now()+14*86400000).toISOString(),id);
      if (employee.email.toLowerCase()===employee.company_email?.toLowerCase()) {
        db.prepare('UPDATE organizations SET setup_token=NULL,setup_token_expires_at=NULL WHERE id=?').run(companyId);
      }
      audit(db,companyId,id,actor(req),'rotate_activation','Admin regenerated pending employee invitation.',employee.status);
      return {employee,token};
    }).immediate();
    const setupUrl=activationUrl(token);
    const sent=input.send_email===true?await sendCustomerActivationEmail(employee.email,employee.company_name,employee.full_name,setupUrl,true).catch(()=>null):null;
    return {setupUrl,emailSent:Boolean(sent?.success)};
  }));
  return router;
}
