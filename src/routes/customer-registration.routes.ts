import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import type Database from 'better-sqlite3';
import { sendCustomerActivationEmail, sendEmail } from '../email-service.js';
import { hashPassword } from '../auth.js';
import {passwordIssue} from '../customer-password.js';
import { findRegistrationSession, issueRegistrationVerification, sendRegistrationVerification, verifyRegistrationEmail } from '../customer-registration-auth.js';
import { suggestedCompanies } from '../company-matching.js';
import { activationUrl, emailField, emailInUse, fields, provisionCompany, provisionEmployee, ProvisioningError, textField } from '../customer-provisioning.js';

function responseError(res: Response, error: unknown) {
  if (error instanceof ProvisioningError) return res.status(error.status).json({error:error.message});
  return res.status(500).json({error:'Unable to complete registration. Please try again.'});
}

async function delivery(email:string, company:string, name:string, token:string, employee:boolean) {
  const setupUrl=activationUrl(token);
  const result=await sendCustomerActivationEmail(email,company,name,setupUrl,employee).catch(()=>null);
  return { setupUrl, emailSent: Boolean(result?.success) };
}

export function createPublicRegistrationRouter(db: Database.Database) {
  const router=Router();
  const limits=new Map<string,{count:number;until:number}>();
  function allowed(key:string,max:number) {
    const now=Date.now();
    const current=limits.get(key);
    if (current && current.until>now) return ++current.count<=max;
    if (limits.size>=4000) for (const [k,entry] of limits) if (entry.until<=now) limits.delete(k);
    if (limits.size>=4000 && !limits.has(key)) return false;
    limits.set(key,{count:1,until:now+15*60000});
    return true;
  }
  router.post('/customer/registration-requests',async(req,res)=>{
    const accepted=()=>res.status(202).json({message:'Registration request received. If a new request was created, check your work email for verification instructions.'});
    try {
      if (!allowed('ip:'+req.ip,40)) return res.status(429).json({error:'Too many requests. Please try again later.'});
      const input=fields(req.body,['company_name','applicant_name','email','phone','gstin','password','confirm_password']);
      const name=textField(input.company_name,'company name',160);
      const applicant=textField(input.applicant_name,'applicant name',120);
      const email=emailField(input.email);
      const phone=textField(input.phone,'phone number',40,false);
      const gstin=textField(input.gstin,'GSTIN',15,false).toUpperCase();
      const password=input.password;
      const issue=passwordIssue(password,{email,company:name,name:applicant});
      if (typeof password!=='string'||issue)throw new ProvisioningError(issue);
      if (password!==input.confirm_password) throw new ProvisioningError('Passwords must match.');
      if (!allowed('email:'+email,4)) return accepted();
      const passwordHash=hashPassword(password);
      const token=db.transaction(()=>{
        if (emailInUse(db,email)) return;
        const id=randomUUID();
        const inserted=db.prepare(`INSERT INTO customer_registration_requests(id,company_name,applicant_name,email,phone,gstin)
          VALUES (?,?,?,?,?,?) ON CONFLICT(email) WHERE status='pending' DO NOTHING`)
          .run(id,name,applicant,email,phone||null,gstin||null);
        if (!inserted.changes) return;
        db.prepare('INSERT INTO customer_registration_credentials(request_id,password_hash) VALUES (?,?)').run(id,passwordHash);
        return issueRegistrationVerification(db,id);
      }).immediate();
      if (token) void sendRegistrationVerification(email,token).catch(()=>undefined);
      return accepted();
    } catch(error) { return responseError(res,error); }
  });
  router.get('/customer/registration-status',(req,res)=>{
    const request=findRegistrationSession(db,req.headers.cookie);
    if (!request) return res.status(401).json({error:'Sign in to view your registration.'});
    const state=request.user_status==='deactivated'?'deactivated':request.status==='rejected'?'rejected':
      request.user_status==='active'?'active':request.verified_at?'under_review':
      request.status==='pending'?'email_pending':'approved_email_pending';
    return res.json({state,email:request.email});
  });
  router.post('/customer/registration-verification/resend',async(req,res)=>{
    const request=findRegistrationSession(db,req.headers.cookie);
    if (!request) return res.status(401).json({error:'Sign in to manage your registration.'});
    if (!allowed('resend:'+req.ip,12)) return res.status(429).json({error:'Too many attempts. Please try again later.'});
    if (request.verified_at || request.status==='rejected' || request.user_status==='deactivated') return res.status(409).json({error:'This request does not need email verification.'});
    const token=issueRegistrationVerification(db,request.id);
    if (!token) return res.status(429).json({error:'Please wait at least one minute between verification emails.'});
    const result=await sendRegistrationVerification(request.email,token).catch(()=>null);
    if (!result?.success) return res.status(503).json({error:'Email delivery failed. Please try again in one minute.'});
    return res.json({success:true});
  });
  router.post('/customer/registration-verification',(req,res)=>{
    try {
      const request=findRegistrationSession(db,req.headers.cookie);
      if (!request) return res.status(401).json({error:'Sign in to verify your registration.'});
      if (!allowed('verify:'+req.ip,40)) return res.status(429).json({error:'Too many attempts. Please try again later.'});
      verifyRegistrationEmail(db,request.id,fields(req.body,['token']).token);
      return res.json({success:true});
    } catch(error) { return responseError(res,error); }
  });
  return router;
}

interface Registration {
  id:string; company_name:string; applicant_name:string; email:string; phone:string|null; gstin:string|null; status:string;
}

export function createAdminRegistrationRouter(db: Database.Database) {
  const router=Router();
  const companies=()=>db.prepare('SELECT id,name,gstin,email FROM organizations ORDER BY name,id')
    .all() as { id:string; name:string; gstin:string|null; email:string }[];
  router.get('/companies/name-matches',(req,res)=>{
    try {
      const name=textField(req.query.name,'company name',160);
      res.json({suggestions:suggestedCompanies(companies(),name)});
    } catch(error) { return responseError(res,error); }
  });
  router.get('/registration-requests',(req,res)=>{
    const status=req.query.status ?? 'pending';
    if (!['pending','approved_existing','approved_new','rejected'].some(value=>value===status))
      return res.status(400).json({error:'Invalid registration status.'});
    const page=Number(req.query.page ?? 1);
    if (!Number.isSafeInteger(page) || page<1 || page>1000000) return res.status(400).json({error:'Invalid page.'});
    const query=typeof req.query.q==='string'?req.query.q.trim().slice(0,160):'';
    const rows=db.prepare(`SELECT r.*, o.name AS selected_company_name,c.verified_at AS email_verified_at,
      CASE WHEN c.request_id IS NULL THEN 1 ELSE 0 END AS legacy_registration,
      CASE WHEN r.status IN ('approved_existing','approved_new') THEN
        COALESCE(u.status,'pending_activation') END AS activation_status
      FROM customer_registration_requests r LEFT JOIN organizations o ON o.id=r.company_id
      LEFT JOIN customer_registration_credentials c ON c.request_id=r.id
      LEFT JOIN platform_users u ON u.organization_id=r.company_id AND LOWER(u.email)=r.email AND u.role='customer'
      WHERE r.status=? AND (?='' OR instr(lower(r.company_name || ' ' || r.applicant_name || ' ' || r.email),lower(?))>0)
      ORDER BY r.created_at DESC,r.id DESC LIMIT 21 OFFSET ?`).all(status,query,query,(page-1)*20);
    res.json({requests:rows.slice(0,20),hasMore:rows.length>20});
  });
  router.get('/registration-requests/:id/matches',(req,res)=>{
    const request=db.prepare('SELECT * FROM customer_registration_requests WHERE id=?').get(req.params.id) as Registration|undefined;
    if (!request) return res.status(404).json({error:'Registration request not found.'});
    const directory=companies();
    return res.json({suggestions:suggestedCompanies(directory,request.company_name,request.gstin),companies:directory});
  });
  router.post('/companies/:id/employees',async(req,res)=>{
    try {
      const input=fields(req.body,['full_name','email','phone','verified']);
      if (input.verified!==true) throw new ProvisioningError('Confirm the employee belongs to the selected company.');
      const profile={full_name:textField(input.full_name,'employee name',120),email:emailField(input.email),
        phone:textField(input.phone,'phone number',40,false)};
      const employee=db.transaction(()=>provisionEmployee(db,String(req.params.id),profile)).immediate();
      const sent=await delivery(employee.email,employee.company.name,employee.full_name,employee.token,true);
      return res.status(201).json({company:employee.company,member:{id:employee.id,email:employee.email,full_name:employee.full_name,status:employee.status},...sent});
    } catch(error) { return responseError(res,error); }
  });
  router.post('/registration-requests/:id/decision',async(req,res)=>{
    try {
      const input=fields(req.body,['action','company_id','verified','reason']);
      const action=input.action;
      if (action!=='approve_existing' && action!=='approve_new' && action!=='reject') throw new ProvisioningError('Select a decision.');
      const companyId=action==='approve_existing'?textField(input.company_id,'company',120):null;
      if (action!=='approve_existing' && input.company_id!==undefined) throw new ProvisioningError('A selected company is only allowed for existing-company approval.');
      if (action!=='reject' && input.verified!==true) throw new ProvisioningError('Confirm you verified the applicant’s company relationship.');
      const reason=textField(input.reason,'decision note',500,action==='reject');
      const admin=(req as typeof req & { adminUser:{userId:string} }).adminUser.userId;
      const result=db.transaction(()=>{
        const request=db.prepare('SELECT * FROM customer_registration_requests WHERE id=?').get(req.params.id) as Registration|undefined;
        if (!request) throw new ProvisioningError('Registration request not found.',404);
        if (request.status!=='pending') throw new ProvisioningError('This request has already been decided.',409);
        const signup=db.prepare('SELECT password_hash,verified_at FROM customer_registration_credentials WHERE request_id=?')
          .get(request.id) as {password_hash:string;verified_at:string|null}|undefined;
        let invite: {companyId:string;companyName:string;token:string;employee:boolean}|null=null;
        let userId:string|undefined;
        if (companyId) {
          const employee=provisionEmployee(db,companyId,{full_name:request.applicant_name,email:request.email,phone:request.phone||''});
          userId=employee.id;
          invite={companyId,companyName:employee.company.name,token:employee.token,employee:true};
        } else if (action==='approve_new') {
          const company=provisionCompany(db,{name:request.company_name,email:request.email,phone:request.phone||'',gstin:request.gstin||''});
          userId='usr_company_'+randomUUID();
          db.prepare(`INSERT INTO platform_users(id,email,password_hash,role,organization_id,full_name,phone,status)
            VALUES (?,?,'','customer',?,?,?,'pending_activation')`)
            .run(userId,request.email,company.id,request.applicant_name,request.phone||'');
          invite={companyId:company.id,companyName:company.name,token:company.setup_token,employee:false};
        }
        if (signup && userId && invite) {
          db.prepare(`UPDATE platform_users SET password_hash=?,status=?,activation_token=NULL,activation_token_expires_at=NULL WHERE id=?`)
            .run(signup.password_hash,signup.verified_at?'active':'pending_registration',userId);
          db.prepare('UPDATE customer_registration_credentials SET user_id=?,password_hash=NULL WHERE request_id=?').run(userId,request.id);
          if (!invite.employee) db.prepare('UPDATE organizations SET setup_token=NULL,setup_token_expires_at=NULL WHERE id=?').run(invite.companyId);
        }
        db.prepare(`UPDATE customer_registration_requests SET status=?,company_id=?,decided_by=?,decision_reason=?,decided_at=CURRENT_TIMESTAMP
          WHERE id=?`).run(action==='reject'?'rejected':action==='approve_new'?'approved_new':'approved_existing',
          invite?.companyId??null,admin,reason||null,request.id);
        return {request,invite,signup};
      }).immediate();
      const info=result.invite && !result.signup?await delivery(result.request.email,result.invite.companyName,result.request.applicant_name,result.invite.token,result.invite.employee):{};
      if (!result.invite || result.signup) {
        const message=!result.invite?'Your corporate buyer registration was declined. Contact NexTrade Operations if you need help.':
          result.signup?.verified_at?'Your account is approved. Sign in with the password you chose at registration.':
          'Your registration is approved. Verify your work email before signing in to the buyer workspace.';
        const notification=await sendEmail({to:result.request.email,subject:'NexTrade buyer registration decision',html:`<p>${message}</p>`}).catch(()=>null);
        Object.assign(info,{emailSent:Boolean(notification?.success)});
      }
      return res.json({success:true,companyId:result.invite?.companyId??null,...info});
    } catch(error) { return responseError(res,error); }
  });
  return router;
}
