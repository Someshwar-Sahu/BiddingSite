import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {fingerprint} from './build-fingerprint.mjs';
import {digest,regularFiles,releaseKind,runtimeFiles,verifyRelease} from './release-integrity.mjs';

const root=fs.realpathSync(path.resolve(import.meta.dirname,'..'));
const qa=path.join(root,'NexTrade-QA');
const zip=path.join(qa,'NexTrade_Billing_Production_Release.zip');
const capacityZip=path.join(qa,'NexTrade_Host_Capacity_Tools.zip');
const inputs=['src','client','package.json','package-lock.json','tsconfig.json','vite.config.ts','scripts','start-nextrade.cmd','stop-nextrade.cmd','status-nextrade.cmd','backup-nextrade.cmd','restore-nextrade.cmd','verify-nextrade.cmd','package-nextrade.cmd','.env.example'];
const gate=['fixture-preflight','native-dependencies','backend-types','frontend-types','backend-build','frontend-build','backend-fingerprint','frontend-fingerprint','phase10-operations','https-regression','phase10-vitest'];
const readJSON=file=>JSON.parse(fs.readFileSync(file,'utf8'));

function selectVerifiedBuild() {
  const source=fingerprint(root,inputs);
  const candidates=[];
  for(const item of fs.readdirSync(qa,{withFileTypes:true})) {
    if(!item.isDirectory()||!item.name.startsWith('phase10-release-'))continue;
    const stage=path.join(qa,item.name);
    for(const evidence of [stage,...fs.readdirSync(stage,{withFileTypes:true}).filter(dir=>dir.isDirectory()&&dir.name.startsWith('retry-')).map(dir=>path.join(stage,dir.name))]) {
      const file=path.join(evidence,'phase10-coverage.json');
      if(!fs.existsSync(file))continue;
      const report=readJSON(file);
      if(report.scope==='release'&&report.stage===stage&&report.source===source&&gate.every(name=>report.checks[name]?.status===0)&&Object.values(report.checks).every(check=>check.status===0)&&report.items.filter(item=>item.suite).every(item=>item.result==='Passed'))
        candidates.push({stage,evidence,source,time:fs.statSync(file).mtimeMs});
    }
  }
  candidates.sort((a,b)=>b.time-a.time);
  assert.ok(candidates.length,'Run tests\\run-phase10-release.cmd and obtain the passing gate for current source.');
  const chosen=candidates[0];
  assert.equal(fingerprint(chosen.stage,inputs),chosen.source,'Verified source differs from stage.');
  const verified=spawnSync(process.execPath,['scripts/build-backend.mjs','--verify'],{cwd:chosen.stage,stdio:'inherit',windowsHide:true});
  assert.equal(verified.status,0,'Backend fingerprint mismatch.');
  const marker=name=>fs.readFileSync(path.join(chosen.stage,'dist/client',name),'utf8').trim();
  assert.equal(fingerprint(chosen.stage,['client','vite.config.ts','package.json','package-lock.json','src/routes/public.routes.ts']),marker('.nextrade-ui-source-fingerprint'));
  assert.equal(fingerprint(chosen.stage,['dist/client'],new Set(['dist/client/.nextrade-ui-source-fingerprint','dist/client/.nextrade-ui-assets-fingerprint'])),marker('.nextrade-ui-assets-fingerprint'));
  return chosen;
}

function copyFile(source,target) {fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);}
function copyTree(source,target,packageTree=false) {
  for(const entry of fs.readdirSync(source,{withFileTypes:true})) {
    if(packageTree&&['node_modules','.git','.cache'].includes(entry.name))continue;
    const from=path.join(source,entry.name),to=path.join(target,entry.name);
    if(entry.isDirectory()) {fs.mkdirSync(to,{recursive:true});copyTree(from,to,packageTree);}
    else if(entry.isFile())copyFile(from,to);
    else throw new Error('Non-regular package entry: '+from);
  }
}
const allows=(conditions,value)=>!conditions?.length||(!conditions.includes('!'+value)&&(!conditions.some(item=>!item.startsWith('!'))||conditions.includes(value)));
function productionModules(source,target) {
  const lock=readJSON(path.join(source,'package-lock.json'));
  assert.equal(lock.lockfileVersion,3);
  const production=Object.entries(lock.packages).filter(([name,entry])=>name&&!entry.dev&&allows(entry.os,process.platform)&&allows(entry.cpu,process.arch));
  const notices=[];
  for(const [relative,entry] of production) {
    assert.ok(relative.startsWith('node_modules/')&&!relative.split('/').some(part=>part==='..'||!part)&&!entry.link,'Unsupported dependency path: '+relative);
    const from=path.join(source,relative),to=path.join(target,relative);
    if(!fs.existsSync(path.join(from,'package.json'))&&entry.optional)continue;
    const installed=readJSON(path.join(from,'package.json'));
    assert.equal(installed.version,entry.version,'Installed dependency differs from lock: '+relative);
    assert.ok(!fs.lstatSync(from).isSymbolicLink(),'Unexpected linked dependency: '+relative);
    fs.mkdirSync(to,{recursive:true});
    copyTree(from,to,true);
    notices.push(relative+' '+installed.version+' | '+(typeof installed.license==='string'?installed.license:JSON.stringify(installed.license??'See package notices')));
  }
  fs.writeFileSync(path.join(target,'DEPENDENCY-LICENSES.txt'),'Dependency inventory and licence identifiers. Original licence and notice files are retained in their published package directories.\n\n'+notices.join('\n')+'\n');
  return notices.length;
}

function prepareCapacityTools(stage,directory) {
  const lock=readJSON(path.join(stage,'package-lock.json'));
  const visited=new Set();
  function visit(relative) {
    if(visited.has(relative))return;
    visited.add(relative);
    const entry=lock.packages[relative];assert.ok(entry,'Missing capacity dependency '+relative);
    if(entry.dev) {
      const from=path.join(stage,relative),to=path.join(directory,relative);
      assert.equal(readJSON(path.join(from,'package.json')).version,entry.version);
      fs.mkdirSync(to,{recursive:true});copyTree(from,to,true);
    }
    for(const name of Object.keys(entry.dependencies??{})) {
      let parent=relative;
      let next;
      while(true) {
        const candidate=path.posix.join(parent,'node_modules',name);
        if(lock.packages[candidate]){next=candidate;break;}
        if(parent==='.')break;
        parent=path.posix.dirname(parent);
      }
      assert.ok(next,'Unresolved capacity dependency '+name);visit(next);
    }
  }
  visit('node_modules/socket.io-client');
  for(const file of ['phase10-capacity.mjs','vendor-qa-fixtures.mjs','fee-fixtures.mjs'])copyFile(path.join(root,'tests',file),path.join(directory,'tests',file));
  fs.writeFileSync(path.join(directory,'CAPACITY-TOOLS.txt'),'Synthetic capacity test tools only. Extract into a separate, unused copy of the production release after verifying the original archive. Never overlay a live production installation. Run node tests\\phase10-capacity.mjs. The test creates its own disposable database and loopback server.\r\n');
}

let staging;
try {
  assert.ok(process.platform==='win32'&&process.arch==='x64'&&process.versions.node==='24.12.0','Package with Windows x64 Node.js 24.12.0, the verified native runtime.');
  assert.ok(!fs.existsSync(zip),'Release ZIP already exists. Preserve or rename it before preparing another.');
  assert.ok(!fs.existsSync(capacityZip),'Capacity tools ZIP already exists. Preserve or rename it before preparing another.');
  const selected=selectVerifiedBuild();
  const example=parseEnv(fs.readFileSync(path.join(selected.stage,'.env.example'),'utf8'));
  for(const name of ['SMTP_USER','SMTP_PASS','RESEND_API_KEY','EMAIL_FROM','ADMIN_INITIAL_EMAIL','ADMIN_INITIAL_PASSWORD','NGROK_AUTHTOKEN'])assert.ok(!example[name],'.env.example contains a nonempty private configuration field: '+name);
  staging=fs.mkdtempSync(path.join(qa,'release-package-'));
  const payload=path.join(staging,'payload');fs.mkdirSync(payload);
  for(const file of runtimeFiles.filter(name=>!['START-HERE.txt','DEPENDENCY-LICENSES.txt'].includes(name)))
    copyFile(path.join(selected.stage,file),path.join(payload,file));
  copyTree(path.join(selected.stage,'dist'),path.join(payload,'dist'));
  const modules=productionModules(selected.stage,payload);
  fs.writeFileSync(path.join(payload,'START-HERE.txt'),[
    'NEXTRADE AUCTIONS | Windows x64 deployment candidate',
    'Install Node.js 24.12.0 x64 and Ngrok. Configure Ngrok authentication privately.',
    'Run verify-nextrade.cmd in the untouched extracted folder to check hashes and native modules.',
    'Copy .env.example to .env or privately transfer your approved .env. Set PORT, APP_BASE_URL (reserved HTTPS origin), DATABASE_PATH and Ngrok settings. Use an empty database path for first deployment.',
    'For existing production records: stop the original installation, run its backup-nextrade.cmd, securely transfer the verified backup, and run restore-nextrade.cmd "backup directory" in the new installation with an unused database path. Never use the manual QA database.',
    'For a fresh database set the private one-time ADMIN_INITIAL_EMAIL and ADMIN_INITIAL_PASSWORD, or bootstrap with NEXTRADE_TUNNEL=off and then enable the tunnel after setup. Remove bootstrap credentials after success.',
    'Run start-nextrade.cmd. Keep its window open. It starts the built backend/frontend and configured Ngrok endpoint. No development build is required.',
    'Use status-nextrade.cmd, backup-nextrade.cmd, and stop-nextrade.cmd from an additional CMD window when needed. Back up after graceful stop for migration.',
    'If copied native dependencies fail, use a fresh extraction and the pinned npm 11.21.3 with npm.cmd ci --omit=dev --include=optional. Then run verify-nextrade.cmd --runtime-only. Keep the original verified extraction separately.',
    'The general ZIP contains no .env, production databases or QA files. Store configuration and backups privately. Confirm the actual Gmail, Ngrok, hosting capacity and legal gates before commercial use.'
  ].join('\r\n')+'\r\n');
  const manifest={kind:releaseKind,classification:'Deployment candidate; external verification and commercial publication pending',node:process.versions.node,platform:process.platform,arch:process.arch,abi:process.versions.modules,npm:'11.21.3',sourceFingerprint:selected.source,verificationStage:path.basename(selected.stage),verificationEvidence:path.relative(selected.stage,selected.evidence)||'.',productionModules:modules,files:Object.fromEntries(regularFiles(payload).map(file=>[file,digest(path.join(payload,file))]))};
  fs.writeFileSync(path.join(payload,'release-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  verifyRelease(payload,{all:true,exact:true});
  assert.equal(spawnSync(process.execPath,[path.join(payload,'scripts/release-integrity.mjs'),'--runtime-only'],{cwd:payload,stdio:'inherit',windowsHide:true}).status,0,'Production dependency probe failed.');
  const temporary=path.join(staging,'release.zip');
  const packed=spawnSync('tar.exe',['-a','-cf',temporary,'-C',payload,'.'],{stdio:'inherit',windowsHide:true});assert.equal(packed.status,0,'ZIP creation failed.');
  const extracted=path.join(staging,'archive-check');fs.mkdirSync(extracted);
  const unpacked=spawnSync('tar.exe',['-xf',temporary,'-C',extracted],{stdio:'inherit',windowsHide:true});assert.equal(unpacked.status,0,'ZIP extraction/integrity failed.');
  verifyRelease(extracted,{all:true,exact:true});
  assert.equal(spawnSync(process.execPath,[path.join(extracted,'scripts/release-integrity.mjs'),'--runtime-only'],{cwd:extracted,stdio:'inherit',windowsHide:true}).status,0,'Extracted dependency probe failed.');
  const capacity=path.join(staging,'capacity-tools');fs.mkdirSync(capacity);
  prepareCapacityTools(selected.stage,capacity);
  const temporaryCapacity=path.join(staging,'capacity.zip');
  assert.equal(spawnSync('tar.exe',['-a','-cf',temporaryCapacity,'-C',capacity,'.'],{stdio:'inherit',windowsHide:true}).status,0,'Capacity tools archive creation failed.');
  fs.copyFileSync(temporary,zip,fs.constants.COPYFILE_EXCL);
  fs.copyFileSync(temporaryCapacity,capacityZip,fs.constants.COPYFILE_EXCL);
  const record={zip,sha256:digest(zip),capacityZip,capacitySha256:digest(capacityZip),stage:selected.stage,evidence:selected.evidence,source:selected.source,archiveFileCount:Object.keys(manifest.files).length,productionModules:modules};
  fs.writeFileSync(path.join(qa,'production-release-record.json'),JSON.stringify(record,null,2)+'\n');
  console.log('PRODUCTION_RELEASE_CREATED '+zip);console.log('ZIP SHA256 '+record.sha256);console.log('Files '+record.archiveFileCount+' · production dependency packages '+modules);
  console.log('Separate synthetic host capacity tools '+capacityZip);console.log('CAPACITY TOOLS SHA256 '+record.capacitySha256);
} catch(error){console.error('NexTrade packaging: '+error.message);if(staging)console.error('Staging retained: '+staging);process.exitCode=1;}
finally {
  if(staging&&!process.exitCode&&path.dirname(fs.realpathSync(staging))===fs.realpathSync(qa)&&path.basename(staging).startsWith('release-package-'))fs.rmSync(staging,{recursive:true,force:true});
}
