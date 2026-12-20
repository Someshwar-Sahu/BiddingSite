import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseEnv} from 'node:util';
import {spawnSync} from 'node:child_process';
import {fingerprint} from './build-fingerprint.mjs';
import {verifyRelease,probeRuntime} from './release-integrity.mjs';

export const root=fs.realpathSync(path.resolve(import.meta.dirname,'..'));
export const logs=path.join(root,'logs');
export const managedFile=path.join(logs,'nextrade-managed.json');
const installId=createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0,32);
export const pipe=process.platform==='win32'?String.raw`\\.\pipe\NexTrade-${installId}`:path.join(logs,'managed.sock');

export async function readConfig() {
  if (Number(process.versions.node.split('.')[0])<22) throw new Error('Install Node.js 22 or newer. Match the verified Windows x64 runtime.');
  const envFile=path.join(root,'.env');
  if (!fs.existsSync(envFile)) throw new Error('Create .env from .env.example and configure the deployment settings.');
  const deploymentKeys=new Set(['PORT','APP_BASE_URL','DATABASE_PATH','SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASS','RESEND_API_KEY','EMAIL_FROM','ADMIN_INITIAL_EMAIL','ADMIN_INITIAL_PASSWORD','NEXTRADE_TUNNEL','NGROK_EXE','NEXTRADE_MANAGED_PROXY','NEXTRADE_INSTANCE_ID']);
  const inherited=Object.fromEntries(Object.entries(process.env).filter(([name])=>!deploymentKeys.has(name.toUpperCase())));
  const env={...inherited,...parseEnv(fs.readFileSync(envFile,'utf8')),NODE_ENV:'production',BIND_HOST:'127.0.0.1'};
  if (!fs.existsSync(path.join(root,'dist/runtime-config.js'))) throw new Error('Application build missing. Run npm.cmd run build:all.');
  const {readRuntimeConfig}=await import('../dist/runtime-config.js');
  const config=readRuntimeConfig(env);
  const database=path.resolve(root,config.database);
  const local='http://127.0.0.1:'+config.port;
  const url=new URL(config.base);
  const tunnelMode=env.NEXTRADE_TUNNEL||'on';
  if (tunnelMode!=='on'&&tunnelMode!=='off') throw new Error('NEXTRADE_TUNNEL must be on or off.');
  if (tunnelMode==='on'&&(url.port||!url.hostname.includes('.'))) throw new Error('Set APP_BASE_URL to the reserved public HTTPS Ngrok hostname.');
  const resolvedDatabase=fs.existsSync(database)?fs.realpathSync(database):fs.existsSync(path.dirname(database))?path.join(fs.realpathSync(path.dirname(database)),path.basename(database)):database;
  for (const item of [database,resolvedDatabase]) {
    if (item.split(path.sep).some(segment=>segment.toLowerCase()==='nextrade-qa'))
      throw new Error('Select a production database outside NexTrade-QA.');
  }
  return {...config,env:{...env,APP_BASE_URL:config.base,DATABASE_PATH:database,
    NEXTRADE_MANAGED_PROXY:tunnelMode==='on'?'ngrok':'',NEXTRADE_TUNNEL:tunnelMode},database,local,
    tunnel:tunnelMode==='on',ngrok:env.NGROK_EXE||'ngrok.exe'};
}

export async function sqlite() {
  try {
    const {default:Database}=await import('better-sqlite3');
    const probe=new Database(':memory:');
    try {probe.exec('CREATE TABLE probe(id INTEGER)');probe.prepare('INSERT INTO probe VALUES (1)').run();}
    finally {probe.close();}
    return Database;
  } catch {
    throw new Error('Native SQLite failed. Match the tested Node.js/Windows architecture or follow the clean installation guide.');
  }
}

export async function verifyBuild() {
  if (!['package.json','package-lock.json','dist/index.js','dist/client/admin.html','dist/client/customer.html',
    'dist/client/vendor.html','dist/client/observer.html','dist/client/finance.html','dist/client/index.html']
    .every(file=>fs.existsSync(path.join(root,file)))) throw new Error('Installation files are missing. Restore the release or run npm.cmd run build:all.');
  if(fs.existsSync(path.join(root,'release-manifest.json'))) {
    verifyRelease(root);
    await probeRuntime(root);
    console.log('Release runtime and native dependencies verified.');
    return;
  }
  const verify=spawnSync(process.execPath,['scripts/build-backend.mjs','--verify'],{cwd:root,stdio:'inherit',windowsHide:true});
  if (verify.status!==0) throw new Error('Backend build fingerprint did not verify.');
  const marker=name=>fs.readFileSync(path.join(root,'dist/client',name),'utf8').trim();
  const sourceMarker='.nextrade-ui-source-fingerprint';
  const assetMarker='.nextrade-ui-assets-fingerprint';
  if (fingerprint(root,['client','vite.config.ts','package.json','package-lock.json','src/routes/public.routes.ts'])!==marker(sourceMarker)||
      fingerprint(root,['dist/client'],new Set(['dist/client/'+sourceMarker,'dist/client/'+assetMarker]))!==marker(assetMarker))
    throw new Error('Frontend fingerprints do not match. Restore the verified release or run npm.cmd run build:all.');
  try {
    const {default:sharp}=await import('sharp');
    await sharp({create:{width:2,height:2,channels:3,background:'#274c9e'}}).png().toBuffer();
  } catch {
    throw new Error('Native Sharp failed. Match the tested Node.js/Windows architecture or follow the clean installation guide.');
  }
}

export function openDatabase(Database,database) {
  const result=new Database(database,{readonly:true,fileMustExist:true});
  if (result.pragma('application_id',{simple:true})===0x4e585141) {
    result.close();
    throw new Error('The selected database is marked as a manual QA fixture.');
  }
  return result;
}
