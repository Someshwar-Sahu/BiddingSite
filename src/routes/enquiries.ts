import {Router,json,type ErrorRequestHandler} from 'express';
import {createHash} from 'node:crypto';
import {sendEmail} from '../email-service.js';

const address=/^[^\s@<>,;:"\\]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
const fields=['name','email','company','interest','message','consent','website'];
const interests=['Purchase','Sale','Both','General enquiry'];
const escape=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');

function configuredMailbox(){
  const env=process.env;
  const transport=(env.SMTP_USER?.trim() && env.SMTP_PASS?.trim()) ||
    (env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim());
  return env.WEB_ENQUIRIES_ENABLED==='true' && transport ? env.WEB_CONTACT_EMAIL?.trim()||'' : '';
}

// A test transport can be injected directly into a local router. HTTP input
// never selects the recipient, transport or sender.
export function enquiryRouter(config?:{mailbox:string;send:typeof sendEmail}){
  const router=Router();
  const mailbox=config?.mailbox??configuredMailbox();
  const send=config?.send??sendEmail;
  const enabled=mailbox.length<=254 && address.test(mailbox);
  const attempts=new Map<string,{count:number;until:number}>();
  const recent=new Map<string,number>();
  const inFlight=new Set<string>();
  const windowMs=10*60*1000;
  router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.get('/',(_req,res)=>res.json({enabled,contact:enabled?mailbox:''}));
  router.post('/',json({limit:'8kb'}),async(req,res)=>{
    if(!enabled)return res.status(503).json({error:'Enquiries are currently closed.'});
    if(!req.is('application/json'))return res.sendStatus(415);
    const now=Date.now();
    for(const [key,value] of attempts)if(value.until<=now)attempts.delete(key);
    for(const [key,until] of recent)if(until<=now)recent.delete(key);
    const ip=digest(req.ip||'unknown');
    const rate=attempts.get(ip)??{count:0,until:now+windowMs};
    if(rate.count>=5 || attempts.size>=5000 || inFlight.size>=10 || recent.size>=1000){
      return res.status(429).json({error:'Too many requests. Please try again later.'});
    }
    rate.count++;
    attempts.set(ip,rate);
    const body=req.body;
    const invalid=()=>res.status(400).json({error:'Check the enquiry fields and consent.'});
    if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!fields.includes(k))||
      body.consent!==true||body.website!==''||!interests.includes(body.interest))return invalid();
    const clean=(key:string,max:number)=>{
      const value=body[key];
      if(typeof value!=='string'||value.length>max||/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f]/.test(value)||
        (key!=='message'&&/[\r\n]/.test(value)))return '';
      return value.trim();
    };
    const name=clean('name',80),email=clean('email',254),company=clean('company',120),message=clean('message',1000);
    if(!name||!company||!address.test(email)||!message)return invalid();
    const key=digest(JSON.stringify([email.toLowerCase(),body.interest,message]));
    if(inFlight.has(key)||recent.has(key))return res.status(409).json({error:'This enquiry was already submitted or is being processed.'});
    inFlight.add(key);
    try{
      const result=await send({to:mailbox,subject:'NexTrade website enquiry - '+body.interest,confidential:true,
        html:'<h2>Website enquiry</h2><p>'+escape(name)+' · '+escape(company)+'</p><p>Contact email: '+
          escape(email)+'</p><p>'+escape(message).replace(/\r?\n/g,'<br>')+'</p>'});
      if(!result.success)throw Error('Transport declined');
      recent.set(key,Date.now()+windowMs);
      return res.status(202).json({accepted:true});
    }catch{
      return res.status(502).json({error:'Delivery could not be confirmed.'});
    }finally{inFlight.delete(key);}
  });
  const invalidBody:ErrorRequestHandler=(error,_req,res,_next)=>{
    res.status(error.status===413?413:400).json({error:'Invalid enquiry data.'});
  };
  router.use(invalidBody);
  return router;
}
