import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import type Database from 'better-sqlite3';
import type { Server } from 'socket.io';
import { parseCookies } from './auth.js';
import { activationUrl, fields, ProvisioningError, textField } from './customer-provisioning.js';
import { generateMagicToken } from './magic-link.js';
import { sendCustomerActivationEmail } from './email-service.js';

type OpenWork={id:string;title:string;status:string;kind:string;responsible_user_id:string|null};
const deactivationStates=['active','pending_activation','pending_registration'];

function companyWork(db: Database.Database, companyId: string) {
  return db.prepare(`SELECT t.id,t.title,t.status,'tender' AS kind,t.created_by_user_id AS responsible_user_id
    FROM tender_requests t WHERE t.customer_org_id=? AND t.converted_auction_id IS NULL AND t.status IN ('pending_review','approved')
    UNION ALL
    SELECT a.id,a.title,a.status,'auction',(SELECT CASE WHEN COUNT(DISTINCT t.created_by_user_id)=1
      THEN MIN(t.created_by_user_id) END FROM tender_requests t
      WHERE t.converted_auction_id=a.id AND t.customer_org_id=a.customer_org_id)
    FROM auctions a WHERE a.customer_org_id=? AND a.status IN ('scheduled','live','extended')
    ORDER BY kind,id`).all(companyId,companyId) as OpenWork[];
}

function companyOperators(db: Database.Database, companyId: string) {
  // Current tender and amendment guards allow unmanaged buyers to act on company work.
  return new Set(db.prepare(`SELECT id FROM platform_users WHERE organization_id=? AND role='customer'
    AND status='active' AND managed_employee=0 AND password_hash<>''`).pluck().all(companyId) as string[]);
}

function deactivationBlock(work: OpenWork[], operators: Set<string>, employeeId: string) {
  if (work.some(item=>item.responsible_user_id===employeeId))
    return 'This employee has outstanding individual work. Resolve it before normal deactivation.';
  if (operators.size===1 && operators.has(employeeId) && work.some(item=>!item.responsible_user_id))
    return 'This employee is the last active buyer authorized to manage unassigned company work.';
  return null;
}

function reactivationStatus(db: Database.Database, companyId: string, employeeId: string) {
  const previous=db.prepare(`SELECT previous_status FROM employee_access_history WHERE organization_id=? AND employee_id=?
    AND action IN ('deactivate','emergency_deactivate') ORDER BY rowid DESC LIMIT 1`).pluck().get(companyId,employeeId);
  return typeof previous==='string' && deactivationStates.includes(previous)?previous:undefined;
}

export function revokeEmployeeAccess(db: Database.Database, io: Server|undefined, companyId: string, employeeId: string,
  actor: string, reason: string, emergency: boolean) {
  const sessions=db.transaction(()=>{
    const employee=member(db,companyId,employeeId);
    if (!deactivationStates.includes(employee.status)) throw new ProvisioningError('This account cannot be deactivated in its current state.',409);
    if (!emergency) {
      const blocked=deactivationBlock(companyWork(db,companyId),companyOperators(db,companyId),employeeId);
      if (blocked) throw new ProvisioningError(blocked,409);
    }
    const tokens=db.prepare("SELECT session_id FROM user_sessions WHERE user_id=? AND role='customer'").pluck().all(employeeId) as string[];
    db.prepare("DELETE FROM user_sessions WHERE user_id=? AND role='customer'").run(employeeId);
    db.prepare('DELETE FROM customer_registration_sessions WHERE request_id IN (SELECT request_id FROM customer_registration_credentials WHERE user_id=?)').run(employeeId);
    db.prepare(`UPDATE platform_users SET status='deactivated',activation_token=NULL,activation_token_expires_at=NULL
      WHERE id=?`).run(employeeId);
    if (employee.email.toLowerCase()===employee.company_email?.toLowerCase()) {
      db.prepare('UPDATE organizations SET setup_token=NULL,setup_token_expires_at=NULL WHERE id=?').run(companyId);
    }
    audit(db,companyId,employeeId,actor,emergency?'emergency_deactivate':'deactivate',reason,employee.status);
    return new Set(tokens);
  }).immediate();
  for (const socket of io?.sockets.sockets.values() ?? []) {
    const cookie=parseCookies(socket.handshake.headers.cookie)['nta_customer_session'];
    const bearer=socket.handshake.headers.authorization?.replace(/^Bearer /,'');
    if (sessions.has(cookie) || (bearer && sessions.has(bearer))) socket.disconnect(true);
  }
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
    return {company,total:employees.length,unassigned_work:work.filter(item=>!item.responsible_user_id),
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
    const activity=accountActivity(db,companyId,id,3,0);
    return {work:work.filter(item=>item.responsible_user_id===id),
      normal_deactivation_block:deactivationBlock(work,companyOperators(db,companyId),id),
      history:activity.entries,history_total:activity.total};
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
    const input=fields(req.body,['action','reason','confirmed']);
    const reason=textField(input.reason,'reason',500);
    if (input.confirmed!==true) throw new ProvisioningError('Confirm this account access change.');
    if (input.action==='deactivate' || input.action==='emergency_deactivate') {
      revokeEmployeeAccess(db,io,companyId,id,actor(req),reason,input.action==='emergency_deactivate');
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
