// Run separately on the intended Windows host. No production configuration or database.
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import os from 'node:os';
import assert from 'node:assert/strict';
import path from 'node:path';
import {verifyRelease} from './release-integrity.mjs';

const root=path.resolve(import.meta.dirname,'..');
verifyRelease(root,{all:true});
for(const key of Object.keys(process.env)){
  if(/^(SMTP_|RESEND_|EMAIL_|ADMIN_INITIAL_|DATABASE_|NEXTRADE_|APP_BASE_URL)/i.test(key))delete process.env[key];
}
Object.assign(process.env,{NODE_ENV:'test',BIND_HOST:'127.0.0.1',DATABASE_PATH:':memory:',NEXTRADE_TUNNEL:'off'});
const {initializeDatabase}=await import('../dist/db.js');
const {createAuctionServer}=await import('../dist/server.js');
const {createSession,createInitialAdmin}=await import('../dist/auth.js');
const db=initializeDatabase(':memory:');
const admin=createInitialAdmin(db,{email:'host-check@example.test',password:'Qa!'+randomUUID()});
const {httpServer,io}=createAuctionServer(db);
try{
  httpServer.listen(0,'127.0.0.1');
  await once(httpServer,'listening');
  const base='http://127.0.0.1:'+httpServer.address().port;
  const cookie='nta_admin_session='+createSession(db,admin.id,'admin');
  const timings=[];
  const start=performance.now();
  await Promise.all(Array.from({length:20},async()=>{
    for(let i=0;i<20;i++){
      const t=performance.now();
      const response=await fetch(base+'/api/admin/me',{headers:{cookie},redirect:'error',signal:AbortSignal.timeout(10000)});
      assert.equal(response.status,200);
      assert.equal((await response.json()).user.userId,admin.id);
      timings.push(performance.now()-t);
    }
  }));
  const seconds=(performance.now()-start)/1000;
  timings.sort((a,b)=>a-b);
  console.log(JSON.stringify({node:process.version,logicalCPUs:os.cpus().length,freeMiB:Math.round(os.freemem()/1048576),
    concurrentLocalClients:20,authenticatedReads:timings.length,p95ms:Math.ceil(timings[379]),maxMs:Math.ceil(timings.at(-1)),readsPerSecond:Math.floor(timings.length/seconds)}));
  console.log('STANDARD_HOST_CHECK_PASSED - local HTTP reads only. Live bidding and internet capacity require separate sizing.');
}finally{
  await new Promise(resolve=>io.close(resolve));
  db.close();
}
