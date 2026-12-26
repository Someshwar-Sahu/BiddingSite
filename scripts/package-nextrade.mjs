import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {parseEnv} from 'node:util';
import {fingerprint} from './build-fingerprint.mjs';
import {digest,regularFiles,releaseKind,runtimeFiles,verifyRelease} from './release-integrity.mjs';

const root=fs.realpathSync(path.resolve(import.meta.dirname,'..'));
import {verifyBuild} from './windows-operations-config.mjs';
const readJSON=file=>JSON.parse(fs.readFileSync(file,'utf8'));
const qa=path.join(root,'NexTrade-QA');
const zip=path.join(qa,'NexTrade_Standard_Candidate.zip');
function copyFile(source,target) {fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);}
function copyTree(source,target,packageTree=false) {
  for(const entry of fs.readdirSync(source,{withFileTypes:true})) {
    if(packageTree&&['node_modules','.git','.cache'].includes(entry.name))continue;
    if(/^\.env(?:\.|$)|\.(?:sqlite|db)(?:-.*)?$/i.test(entry.name)) throw new Error('Private file detected in dependency tree.');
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


let staging;
try {
  assert.ok(process.platform==='win32'&&process.arch==='x64'&&process.versions.node==='24.12.0','Use Windows x64 Node.js 24.12.0.');
  assert.ok(!fs.existsSync(path.join(root,'release-manifest.json')),'Package only from a clean Standard build stage.');
  assert.ok(!fs.existsSync(zip),'Candidate ZIP already exists. Preserve it and use a new build stage.');
  await verifyBuild();
  const example=parseEnv(fs.readFileSync(path.join(root,'.env.example'),'utf8'));
  assert.equal(example.NEXTRADE_TUNNEL,'off');
  assert.equal(example.APP_BASE_URL,'http://127.0.0.1:3018');
  for(const key of Object.keys(example))if(!['PORT','APP_BASE_URL','DATABASE_PATH','SMTP_HOST','SMTP_PORT','NODE_ENV','NEXTRADE_TUNNEL'].includes(key))
    assert.equal(example[key],'','Do not ship configured private settings.');
  fs.mkdirSync(qa,{recursive:true});
  staging=fs.mkdtempSync(path.join(qa,'standard-package-'));
  const payload=path.join(staging,'payload');fs.mkdirSync(payload);
  for(const file of runtimeFiles.filter(name=>!['START-HERE.txt','DEPENDENCY-LICENSES.txt'].includes(name)))
    copyFile(path.join(root,file),path.join(payload,file));
  for(const file of regularFiles(path.join(root,'dist'))){
    assert.ok(/\.(js|css|html|svg|png|ico|woff2?|ttf)$|(?:^|\/)\.nextrade-[a-z-]+-fingerprint$/i.test(file),'Unexpected build artifact: '+file);
    copyFile(path.join(root,'dist',file),path.join(payload,'dist',file));
  }
  const modules=productionModules(root,payload);
  fs.writeFileSync(path.join(payload,'START-HERE.txt'),[
    'NexTrade Auctions | Standard Windows x64 candidate | Final release approval pending',
    'Use Node.js 24.12.0 x64. Extract into a new private directory outside NexTrade-QA.',
    'Run verify-nextrade.cmd before adding files. Copy .env.example to .env. Keep the tunnel off.',
    'Run start-nextrade.cmd and complete Admin setup on the printed loopback URL. Keep this window open.',
    'Use another CMD for status-nextrade.cmd, backup-nextrade.cmd or stop-nextrade.cmd.',
    'Configure private email settings, an authenticated Ngrok installation and the reserved HTTPS APP_BASE_URL before enabling NEXTRADE_TUNNEL=on. Restart after changes.',
    'For migration use a verified Standard backup and restore-nextrade.cmd "backup directory" in an unused installation before first start. Never transfer QA or Advanced data.'
  ].join('\r\n'));
  const manifest={kind:releaseKind,classification:'Standard candidate',node:process.versions.node,platform:process.platform,arch:process.arch,abi:process.versions.modules,
    sourceFingerprint:fingerprint(root,['src','client','scripts','package.json','package-lock.json','tsconfig.json','vite.config.ts']),
    productionModules:modules,files:Object.fromEntries(regularFiles(payload).map(file=>[file,digest(path.join(payload,file))]))};
  fs.writeFileSync(path.join(payload,'release-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  verifyRelease(payload,{all:true,exact:true});
  assert.equal(spawnSync(process.execPath,[path.join(payload,'scripts/release-integrity.mjs'),'--runtime-only'],{cwd:payload,stdio:'inherit',windowsHide:true}).status,0,'Production dependency probe failed.');
  const temporary=path.join(staging,'release.zip');
  const packed=spawnSync('tar.exe',['-a','-cf',temporary,'-C',payload,'.'],{stdio:'inherit',windowsHide:true});assert.equal(packed.status,0,'ZIP creation failed.');
  const extracted=path.join(staging,'archive-check');fs.mkdirSync(extracted);
  const unpacked=spawnSync('tar.exe',['-xf',temporary,'-C',extracted],{stdio:'inherit',windowsHide:true});assert.equal(unpacked.status,0,'ZIP extraction/integrity failed.');
  verifyRelease(extracted,{all:true,exact:true});
  assert.equal(spawnSync(process.execPath,[path.join(extracted,'scripts/release-integrity.mjs'),'--runtime-only'],{cwd:extracted,stdio:'inherit',windowsHide:true}).status,0,'Extracted dependency probe failed.');

  fs.copyFileSync(temporary,zip,fs.constants.COPYFILE_EXCL);
  console.log('Verified extracted candidate: '+extracted);
  console.log('Candidate ZIP: '+zip+' SHA-256 '+digest(zip));
} catch(error){console.error('NexTrade packaging: '+error.message);if(staging)console.error('Staging retained: '+staging);process.exitCode=1;}
