import {useEffect,useState} from 'react';

let brandingRequest:Promise<string|null>|undefined;
function branding() {
  return brandingRequest??=fetch('/api/branding',{cache:'no-cache'})
    .then(response=>response.ok?response.json():null)
    .then(data=>typeof data?.logoUrl==='string' && /^\/api\/branding\/logo\/[a-f0-9]{64}$/.test(data.logoUrl)?data.logoUrl:null)
    .catch(()=>null);
}

export function refreshBranding() {
  brandingRequest=undefined;
  window.dispatchEvent(new Event('nextrade-branding-updated'));
}

export function BrandMark({fallback='NTA'}:{fallback?:string}) {
  const [src,setSrc]=useState<string|null>(null);
  const [loaded,setLoaded]=useState<string|null>(null);
  useEffect(()=>{
    let active=true;
    let sequence=0;
    function refresh(){
      const request=++sequence;
      void branding().then(value=>{if(active && request===sequence)setSrc(value);});
    }
    refresh();
    window.addEventListener('nextrade-branding-updated',refresh);
    return ()=>{active=false;window.removeEventListener('nextrade-branding-updated',refresh);};
  },[]);
  const showLogo=src!==null && loaded===src;
  return <span className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center">
    {!showLogo && <span className="inline-flex h-8 items-center rounded-lg bg-blue-600 px-2 text-xs font-black tracking-wider text-white">{fallback}</span>}
    {src && <img key={src} src={src} alt="NexTrade business logo" className={`h-8 max-w-[5.5rem] rounded-md bg-white p-0.5 object-contain ${showLogo?'block':'hidden'}`}
      onLoad={()=>setLoaded(src)} onError={()=>{setSrc(null);setLoaded(null);}}/>}
  </span>;
}
