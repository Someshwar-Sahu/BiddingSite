import {websiteConfig} from './website-config.mjs';

// Bind only /api/enquiries on the public host. Never relay cookies or arbitrary URLs.
export async function handleEnquiry(request,env,send=fetch){
  const headers={'Cache-Control':'no-store','Content-Type':'application/json'};
  const fail=status=>Response.json({},{status,headers});
  try{
    const {origin,portal}=websiteConfig(env,true);
    const url=new URL(request.url);
    if(url.origin!==origin || url.pathname!=='/api/enquiries' || url.search)return fail(404);
    if(!['GET','POST'].includes(request.method))return fail(405);
    const init={method:request.method,redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)};
    if(request.method==='POST'){
      if(request.headers.get('origin')!==origin)return fail(403);
      if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))return fail(415);
      if(Number(request.headers.get('content-length'))>8192)return fail(413);
      const reader=request.body?.getReader();
      if(!reader)return fail(400);
      const bytes=new Uint8Array(8192);
      let size=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(size+value.length>bytes.length){await reader.cancel();return fail(413);}
        bytes.set(value,size);
        size+=value.length;
      }
      init.body=bytes.slice(0,size);
      init.headers={'Content-Type':'application/json'};
    }
    const response=await send(portal+'/api/enquiries',init);
    if(!response.ok)return fail([400,409,413,415,429,503].includes(response.status)?response.status:502);
    const data=await response.json();
    if(request.method==='POST')return response.status===202 && data.accepted===true
      ? Response.json({accepted:true},{status:202,headers}):fail(502);
    if(typeof data.enabled!=='boolean'||typeof data.contact!=='string')return fail(502);
    return Response.json({enabled:data.enabled,contact:data.enabled?data.contact:''},{headers});
  }catch{return fail(503);}
}
