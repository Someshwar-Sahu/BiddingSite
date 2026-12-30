import {PortalSession} from '../components/PortalSession';
import {useEffect,useState} from 'react';
import {GuideView,general,type Guide} from './GuideView';

export function HelpCenter(){
  const path=location.pathname.replace(/\/$/,'');
  const realm=path.split('/')[2];
  if(realm==='admin'||realm==='customer'||realm==='vendor'){
    return <PortalSession realm={realm}><PrivateGuide realm={realm}/></PortalSession>;
  }
  return <GuideView path={path} guide={general}/>;
}

function PrivateGuide({realm}:{realm:string}){
  const [guide,setGuide]=useState<Guide>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/'+realm+'/help',{cache:'no-store',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])})
      .then(async response=>{
        if(!response.ok) throw Error();
        const data:Guide=await response.json();
        if(!controller.signal.aborted)setGuide(data);
      })
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[realm]);
  if(failed)return <p role="alert" className="p-5">Unable to load this guide. <button className="underline" onClick={()=>location.reload()}>Try again</button></p>;
  if(!guide)return <p role="status" className="p-5">Loading guide…</p>;
  return <GuideView path={location.pathname.replace(/\/$/,'')} guide={guide}/>;
}
