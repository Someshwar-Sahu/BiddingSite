import {Router} from 'express';

const endpoints=[
  ['/customer/login','customer_login'],
  ['/vendor/login','bidder_login'],
  ['/customer/registration-requests','customer_registration']
] as const;

export function loginChallenge(env:NodeJS.ProcessEnv=process.env,send:typeof fetch=fetch){
  const siteKey=env.TURNSTILE_SITE_KEY?.trim()||'';
  const secret=env.TURNSTILE_SECRET_KEY?.trim()||'';
  if(Boolean(siteKey)!==Boolean(secret))throw Error('Configure both Turnstile keys or neither.');
  const router=Router();
  router.get('/login-challenge',(_req,res)=>res.set('Cache-Control','no-store').json({siteKey}));
  if(!siteKey)return router;
  const hostname=new URL(env.APP_BASE_URL||'').hostname;
  for(const [path,action] of endpoints){
    router.post(path,async(req,res,next)=>{
      const token=req.get('X-NexTrade-Challenge');
      const decline=()=>res.status(403).json({error:'Complete the security check and try again.'});
      if(!token||token.length>2048)return decline();
      try{
        const response=await send('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
          method:'POST',body:new URLSearchParams({secret,response:token}),
          redirect:'error',signal:AbortSignal.timeout(8000)
        });
        if(!response.ok)throw Error('Verification unavailable');
        const result=await response.json() as {success?:boolean;action?:string;hostname?:string};
        if(result.success!==true||result.action!==action||result.hostname!==hostname)return decline();
      }catch{
        return res.status(503).json({error:'The security check is unavailable. Please try again shortly.'});
      }
      next();
    });
  }
  return router;
}
