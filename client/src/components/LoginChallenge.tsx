import {useEffect,useRef,useState} from 'react';

type Widget={
  render:(container:HTMLElement,config:Record<string,unknown>)=>string;
  remove:(id:string)=>void;
};
let script:Promise<Widget>|undefined;
function loadWidget(){
  if(!script)script=new Promise<Widget>((resolve,reject)=>{
    const tag=document.createElement('script');
    tag.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    tag.async=true;
    const timer=window.setTimeout(()=>reject(Error('timeout')),15000);
    tag.onload=()=>{
      clearTimeout(timer);
      const api=(window as Window & {turnstile?:Widget}).turnstile;
      if(api)resolve(api);else reject(Error('unavailable'));
    };
    tag.onerror=()=>{clearTimeout(timer);reject(Error('offline'));};
    document.head.appendChild(tag);
  }).catch(error=>{script=undefined;throw error;});
  return script;
}

export function useLoginChallenge(action:'customer_login'|'bidder_login'|'customer_registration',active=true){
  const container=useRef<HTMLDivElement>(null);
  const [key,setKey]=useState<string>();
  const [token,setToken]=useState('');
  const [failed,setFailed]=useState(false);
  const [request,setRequest]=useState(0);
  const refresh=()=>{setToken('');setFailed(false);setRequest(n=>n+1);};
  useEffect(()=>{
    if(!active)return;
    let disposed=false;
    let remove:(()=>void)|undefined;
    async function start(){
      const response=await fetch('/api/login-challenge',{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw Error();
      const {siteKey}=await response.json();
      if(typeof siteKey!=='string')throw Error();
      if(disposed)return;
      setKey(siteKey);
      if(!siteKey)return;
      const widget=await loadWidget();
      if(disposed||!container.current)return;
      const fail=()=>{if(!disposed){setToken('');setFailed(true);}};
      const id=widget.render(container.current,{
        sitekey:siteKey,action,size:'flexible','response-field':false,
        callback:(value:string)=>{if(!disposed){setToken(value);setFailed(false);}},
        'expired-callback':fail,'error-callback':fail,'timeout-callback':fail
      });
      remove=()=>widget.remove(id);
    }
    void start().catch(()=>{if(!disposed)setFailed(true);});
    return ()=>{disposed=true;remove?.();};
  },[request,action,active]);
  const headers:Record<string,string>=token?{'X-NexTrade-Challenge':token}:{};
  const ready=!failed && (key===''||!!token);
  const widget=<div hidden={key===''&&!failed}>
    <div ref={container}/>
    {failed?<div role="alert">Security check unavailable. <button type="button" className="underline" onClick={refresh}>Try again</button></div>:
      key===undefined?<span role="status">Checking sign-in options…</span>:null}
  </div>;
  return {ready,headers,widget,retry:()=>{if(key)refresh();}};
}
