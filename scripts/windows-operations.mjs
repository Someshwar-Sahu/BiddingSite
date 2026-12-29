import {fork,spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {logs,managedFile,openDatabase,pipe,readConfig,root,sqlite,verifyBuild} from './windows-operations-config.mjs';
import {digest,regularFiles} from './release-integrity.mjs';

const logFiles=Object.fromEntries(['application','ngrok','supervisor'].map(name=>[name,path.join(logs,name+'.log')]));
const maxLogBytes=2*1024*1024;
const mode=process.argv[2];

function log(name,value) {
  const file=logFiles[name];
  const line=Buffer.from(value);
  const size=fs.statSync(file,{throwIfNoEntry:false})?.size??0;
  if (size+line.length>maxLogBytes) {
    if (fs.existsSync(file)) fs.renameSync(file,file+'.previous');
    if (line.length>maxLogBytes) return;
  }
  fs.appendFileSync(file,line);
}

function note(message) {
  console.log(message);
  log('supervisor',new Date().toISOString()+' '+message+'\n');
}

async function listen(server,...address) {
  server.listen(...address);
  await once(server,'listening');
}

async function checkLocalPort(port) {
  const probe=net.createServer();
  await listen(probe,port,'127.0.0.1');
  await new Promise((resolve,reject)=>probe.close(error=>error?reject(error):resolve()));
}

async function archiveStaleRecord(currentPort) {
  const record=JSON.parse(fs.readFileSync(managedFile,'utf8'));
  if(!Number.isSafeInteger(record.pid)||record.pid<=0||!Number.isInteger(record.port)||record.port<1||record.port>65535)
    throw new Error('The previous ownership record is invalid. Inspect it before restarting.');
  // The control pipe is held by this launcher. An orphan can still be
  // closing sockets and flushing SQLite after its IPC channel disappeared.
  const owners=[record.pid,record.appPid,record.tunnelPid].filter(pid=>pid!==undefined);
  if(owners.some(pid=>!Number.isSafeInteger(pid)||pid<=0))
    throw new Error('Invalid process ID in the previous ownership record.');
  const inUse=pid=>{
    if(pid===process.pid)return false; // Windows recycled the ID for this launcher.
    try {process.kill(pid,0);return true;}
    catch(error){if(error.code==='ESRCH')return false;throw error;}
  };
  const deadline=Date.now()+15000;
  if(owners.some(inUse))note('Waiting up to 15 seconds for the previous instance to close.');
  while(owners.some(inUse)){
    if(Date.now()>=deadline)throw new Error('Previous process IDs still in use: '+owners.filter(inUse).join(', ')+'. Check the application and Ngrok. No process was terminated.');
    await wait(250);
  }
  for(const port of new Set([record.port,currentPort]))await checkLocalPort(port);
  fs.renameSync(managedFile,path.join(logs,'nextrade-managed.stale-'+randomUUID()+'.json'));
  note('Recovered the stale ownership record from the previous shutdown.');
}

async function ready(url,id,report=()=>{}) {
  try {
    const response=await fetch(url+'/health',{redirect:'error',signal:AbortSignal.timeout(3500),
      headers:{'ngrok-skip-browser-warning':'true'}});
    if (!response.ok) {report('Health endpoint returned HTTP '+response.status);return false;}
    const result=await response.json();
    if(result.status!=='healthy') {report('Health response did not report a healthy application');return false;}
    if(result.instance!==id) {report('Health response did not match the managed instance');return false;}
    return true;
  } catch(error) {
    report('Health request failed ('+(error.cause?.code??error.code??error.name??'unknown')+')');
    return false;
  }
}

async function awaitReady(url,id,child,timeout) {
  if(!child?.pid||!Number.isFinite(timeout)||timeout<=0) throw new Error('Readiness check requires a managed child process and a positive timeout.');
  const end=Date.now()+timeout;
  let detail='No health response received';
  while (Date.now()<end && child.exitCode===null && child.signalCode===null) {
    if (await ready(url,id,message=>{detail=message;})) return;
    await wait(350);
  }
  if(child.exitCode!==null||child.signalCode!==null)
    throw new Error('Managed process exited before readiness (exit code '+child.exitCode+', signal '+child.signalCode+'). Last check: '+detail+'.');
  throw new Error('Managed readiness timed out after '+timeout/1000+' seconds. Last check: '+detail+'.');
}

function print(config,state) {
  console.log('Status: '+state.summary);
  console.log('Application: '+state.app+' · Ngrok: '+state.tunnel);
  console.log('Local URL: '+config.local+' · Port: '+config.port);
  console.log('Public URL: '+config.base);
  console.log('Database: '+config.database);
  for (const [name,file] of Object.entries(logFiles)) console.log(name+' log: '+file);
}

function managedRequest(action) {
  const record=JSON.parse(fs.readFileSync(managedFile,'utf8'));
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection(pipe,()=>socket.write(JSON.stringify({action,capability:record.capability})+'\n'));
    let payload='';
    socket.setEncoding('utf8');
    socket.setTimeout(10_000,()=>socket.destroy(new Error('Managed supervisor did not respond.')));
    socket.once('error',reject);
    socket.once('end',()=>reject(new Error('Managed supervisor closed without a response.')));
    socket.on('data',chunk=>{
      payload+=chunk;
      if (payload.length>12000) return socket.destroy(new Error('Invalid managed response.'));
      const end=payload.indexOf('\n');
      if (end<0) return;
      try {
        const reply=JSON.parse(payload.slice(0,end));
        if (reply.id!==record.id) throw new Error('Managed supervisor identity could not be verified.');
        resolve({reply,record});
      } catch(error) {reject(error);}
      finally {socket.destroy();}
    });
  });
}

async function backup(config) {
  if(fs.existsSync(managedFile)) {
    const {record}=await managedRequest('status');
    if(path.resolve(record.database)!==config.database) throw new Error('The running database differs from .env. Stop NexTrade or restore the running configuration before backup.');
  }
  const Database=await sqlite();
  const source=openDatabase(Database,config.database);
  const base=path.join(root,'backups');
  let staging;
  try {
    fs.mkdirSync(base,{recursive:true});
    const tag=new Date().toISOString().replaceAll(':','-')+'-'+randomUUID();
    staging=fs.mkdtempSync(path.join(base,'.pending-'+tag+'-'));
    const target=path.join(staging,'nextrade.sqlite');
    await source.backup(target);
    const copy=new Database(target,{fileMustExist:true});
    try {
      if(copy.pragma('journal_mode = DELETE',{simple:true})!=='delete')throw new Error('Could not finalize the standalone backup database.');
      if (copy.pragma('integrity_check',{simple:true})!=='ok') throw new Error('SQLite backup failed integrity verification.');
    } finally {copy.close();}
    for(const suffix of ['-wal','-shm','-journal'])if(fs.existsSync(target+suffix))throw new Error('Backup database has an unexpected SQLite sidecar.');
    const reports=['storage/reports','data/reports'].filter(name=>fs.existsSync(path.join(root,name)));
    for (const name of reports) fs.cpSync(path.join(root,name),path.join(staging,name),{recursive:true,
      filter:file=>{const stat=fs.lstatSync(file);return !stat.isSymbolicLink()&&(stat.isDirectory()||/\.pdf$/i.test(file));}});
    fs.writeFileSync(path.join(staging,'backup.json'),JSON.stringify({kind:'standard-backup-v1',createdAt:new Date().toISOString(),
      node:process.version,database:'nextrade.sqlite',reports,sqliteIntegrity:'ok',
      files:Object.fromEntries(regularFiles(staging).map(file=>[file,digest(path.join(staging,file))]))},null,2)+'\n');
    const destination=path.join(base,tag);
    fs.renameSync(staging,destination);
    staging=undefined;
    console.log('Verified backup: '+destination);
  } finally {
    source.close();
    if (staging) console.error('Incomplete backup retained for inspection: '+staging);
  }
}

async function start(config) {
  const Database=await sqlite();
  await verifyBuild();
  fs.accessSync(path.dirname(config.database),fs.constants.R_OK|fs.constants.W_OK);
  if (fs.existsSync(config.database)) {
    fs.accessSync(config.database,fs.constants.R_OK|fs.constants.W_OK);
    openDatabase(Database,config.database).close();
  }
  if (config.tunnel) {
    const result=spawnSync(config.ngrok,['version'],{windowsHide:true,stdio:'ignore',timeout:5000});
    if (result.error?.code==='ENOENT') throw new Error('Ngrok executable missing. Install Ngrok or set NGROK_EXE to its absolute executable path.');
    if (result.status!==0) throw new Error('Ngrok could not run. Verify the executable and your Ngrok configuration.');
  }
  if(!fs.existsSync(config.database)&&['-wal','-shm','-journal'].some(s=>fs.existsSync(config.database+s)))
    throw new Error('Unexpected database sidecars. Inspect the installation before startup.');
  const id=randomUUID(),capability=randomUUID()+randomUUID();
  let child,tunnel,stopping=false,control,stopWork,lock;
  const running=process=>Boolean(process?.pid&&process.exitCode===null&&process.signalCode===null);
  const state=async()=>{
    const alive=running(child),tunnelAlive=running(tunnel);
    const [isLocal,isPublic]=await Promise.all([alive&&ready(config.local,id),tunnelAlive&&ready(config.base,id)]);
    return {summary:stopping?'Stopping':isLocal&&isPublic?'Fully online':isLocal?'Application running locally only':
      tunnelAlive?'Tunnel running but application unavailable':alive?'Application unhealthy or starting':'Stopped',
      app:isLocal?'Ready':alive?'Process running':'Stopped',tunnel:isPublic?'Public endpoint verified':tunnelAlive?'Process running':'Stopped'};
  };
  function stop() {
    return stopWork??=(async()=>{
      stopping=true;
      if (running(tunnel)) {
        const exit=once(tunnel,'exit');
        tunnel.kill();
        await exit;
      }
      if (running(child)) {
        const exit=once(child,'exit');
        if (child.connected) child.send('nextrade-shutdown',()=>{});
        const closed=await Promise.race([exit.then(()=>true),wait(15_000, false,{ref:false})]);
        if (!closed) {
          note('Application has not completed graceful shutdown. Waiting for owned process to finish.');
          await exit;
        }
      }
    })();
  }
  try {
    // Commands act only through the live, installation-specific supervisor.
    // A stale PID cannot authorize stopping any process.
    control=net.createServer(socket=>{
      let payload='';
      let received=false;
      socket.setEncoding('utf8');
      socket.setTimeout(5000,()=>socket.destroy());
      socket.on('error',()=>{});
      socket.on('data',async chunk=>{
        if (received) return;
        payload+=chunk;
        if (payload.length>2000) return socket.destroy();
        const end=payload.indexOf('\n');
        if (end<0) return;
        received=true;
        try {
          const request=JSON.parse(payload.slice(0,end));
          if (request.capability!==capability) return socket.destroy();
          if (request.action==='status') socket.end(JSON.stringify({id,state:await state()})+'\n');
          else if (request.action==='stop') {
            socket.end(JSON.stringify({id,stopping:true})+'\n');
            void stop().catch(()=>note('Managed shutdown failed.'));
          } else socket.destroy();
        } catch {socket.destroy();}
      });
    });
    await listen(control,pipe);
    // Hold the Windows supervisor pipe throughout recovery so another launcher
    // cannot replace the record while this instance checks its former owner.
    if(process.platform==='win32'&&fs.existsSync(managedFile)) await archiveStaleRecord(config.port);
    else await checkLocalPort(config.port);
    function recordOwner(){
      const temp=managedFile+'.'+randomUUID();
      fs.writeFileSync(temp,JSON.stringify({id,capability,pid:process.pid,local:config.local,base:config.base,
        port:config.port,database:config.database,appPid:child?.pid,tunnelPid:tunnel?.pid})+'\n',{flag:'wx',mode:0o600});
      fs.renameSync(temp,managedFile);
      lock=true;
    }
    recordOwner();
    const interrupt=()=>{void stop().catch(()=>note('Managed shutdown failed.'));};
    process.once('SIGINT',interrupt);
    process.once('SIGTERM',interrupt);
    process.once('SIGHUP',interrupt);
    child=fork(path.join(root,'dist/index.js'),[],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe','ipc'],
      env:{...config.env,NEXTRADE_INSTANCE_ID:id}});
    recordOwner();
    child.on('error',()=>note('The application process could not be started or contacted.'));
    for (const stream of [child.stdout,child.stderr]) stream.on('data',chunk=>log('application',chunk));
    const applicationExit=once(child,'exit');
    try {await awaitReady(config.local,id,child,60_000);}
    catch(error) {throw new Error('Application startup failed. '+error.message+' Inspect the application log.');}
    if (config.tunnel && !stopping) {
      const db=openDatabase(Database,config.database);
      try {
        if (!db.prepare("SELECT 1 FROM platform_users WHERE role='admin' AND status='active' AND password_hash<>'' LIMIT 1").get())
          throw new Error('Complete private Admin bootstrap before permitting public Ngrok access.');
      } finally {db.close();}
      // Ngrok reads its installed configuration. Application credentials in
      // .env are passed to the application child only.
      const ngrokEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^(SMTP_|RESEND_|ADMIN_INITIAL_|EMAIL_FROM$)/i.test(key)));
      tunnel=spawn(config.ngrok,['http',config.local,'--url='+config.base,'--inspect=false','--log=stdout'],
        {cwd:root,env:ngrokEnv,stdio:['ignore','pipe','pipe'],windowsHide:true});
      recordOwner();
      tunnel.on('error',()=>note('Ngrok could not be started. Check its executable and configuration.'));
      for (const stream of [tunnel.stdout,tunnel.stderr]) stream.on('data',chunk=>log('ngrok',chunk));
      try {await awaitReady(config.base,id,tunnel,60_000);}
      catch(error) {throw new Error('Ngrok did not publish this application. '+error.message+' Inspect the Ngrok log and confirm the configured domain.');}
      tunnel.once('exit',()=>{if(!stopping)note('Ngrok disconnected. The application is running locally. Check the tunnel log and use the managed stop/start commands to reconnect.');});
    }
    print(config,await state());
    note('Keep this window open. Use stop-nextrade.cmd or Ctrl+C for managed shutdown.');
    await applicationExit;
    if (!stopping) throw new Error('Application exited unexpectedly. Inspect the application log.');
  } catch(error) {
    if (error.code==='EADDRINUSE'||(error.code==='EACCES'&&error.address===pipe)) throw new Error('A managed instance or another process is using the port or supervisor endpoint. Run status-nextrade.cmd first.');
    if (!stopping) throw error;
  } finally {
    await stop();
    try {
      if(lock!==undefined) {
        fs.unlinkSync(managedFile);
      }
    } finally {
      if(control?.listening) await new Promise(resolve=>control.close(resolve));
    }
  }
}

try {
  if (mode==='stop'||mode==='status') {
    if (!fs.existsSync(managedFile)) {
      const config=await readConfig();
      print(config,{summary:'Stopped',app:'No managed instance',tunnel:'No managed instance'});
    } else {
      const {reply,record}=await managedRequest(mode).catch(error=>{
        if(['ENOENT','ECONNREFUSED'].includes(error.code))throw new Error('Supervisor unavailable. Run start-nextrade.cmd to check the old owner and safely recover an interrupted shutdown.');
        throw error;
      });
      if (mode==='status') print(record,reply.state);
      else {
        const deadline=Date.now()+25_000;
        while (fs.existsSync(managedFile)&&Date.now()<deadline) await wait(250);
        if (fs.existsSync(managedFile)) throw new Error('Graceful shutdown is still pending. Check the original startup window.');
        console.log('Managed NexTrade and Ngrok processes stopped.');
      }
    }
  } else if (mode==='start'||mode==='backup') {
    const config=await readConfig();
    if (mode==='backup') await backup(config);
    else {
      fs.mkdirSync(logs,{recursive:true});
      if (process.platform!=='win32'&&fs.existsSync(managedFile)) throw new Error('A managed instance or a stale ownership record exists. Run status-nextrade.cmd first.');
      await start(config);
    }
  } else throw new Error('Use the start, stop, status or backup command.');
} catch(error) {
  console.error('NexTrade: '+(error.code==='ENOENT'?'A required file, executable or live supervisor is unavailable. Check the startup log and configuration.':error.message));
  process.exitCode=1;
}
