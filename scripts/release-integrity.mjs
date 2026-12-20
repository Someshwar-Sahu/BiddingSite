import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

export const releaseKind='nextrade-windows-x64-production';
export const runtimeFiles=['package.json','package-lock.json','.env.example','start-nextrade.cmd','stop-nextrade.cmd','status-nextrade.cmd','backup-nextrade.cmd','restore-nextrade.cmd','verify-nextrade.cmd','scripts/windows-operations.mjs','scripts/windows-operations-config.mjs','scripts/release-integrity.mjs','scripts/build-fingerprint.mjs','scripts/restore-backup.mjs','START-HERE.txt','DEPENDENCY-LICENSES.txt'];
export const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');

export function regularFiles(directory,prefix='') {
  return fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry=>{
    const relative=prefix+entry.name;
    if(entry.isDirectory())return regularFiles(path.join(directory,entry.name),relative+'/');
    if(!entry.isFile())throw new Error('Unexpected non-regular file: '+relative);
    return [relative];
  });
}

function safePath(root,relative) {
  if(typeof relative!=='string'||!relative||relative.includes('\\')||relative.includes(':')||relative.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error('Invalid release file path.');
  return path.join(root,...relative.split('/'));
}

export function verifyRelease(root,{all=false,exact=false}={}) {
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'release-manifest.json'),'utf8'));
  if(manifest.kind!==releaseKind||manifest.node!==process.versions.node||manifest.platform!==process.platform||manifest.arch!==process.arch||manifest.abi!==process.versions.modules)
    throw new Error('Use the verified Windows x64 Node.js '+manifest.node+' runtime.');
  const files=manifest.files;
  if(!files||typeof files!=='object'||!runtimeFiles.every(file=>Object.hasOwn(files,file))||!Object.hasOwn(files,'dist/index.js')||!Object.hasOwn(files,'dist/client/index.html'))
    throw new Error('Release manifest is incomplete.');
  for(const [relative,hash] of Object.entries(files)) {
    const target=safePath(root,relative);
    if(!all&&relative.startsWith('node_modules/'))continue;
    if(!/^[a-f0-9]{64}$/.test(hash)||!fs.lstatSync(target).isFile()||digest(target)!==hash)throw new Error('Release file integrity mismatch: '+relative);
  }
  if(exact) {
    const actual=regularFiles(root).filter(file=>file!=='release-manifest.json');
    if(actual.length!==Object.keys(files).length||actual.some(file=>!Object.hasOwn(files,file)))throw new Error('Unexpected files in fresh release extraction.');
  }
  return manifest;
}

export async function probeRuntime(root) {
  const require=createRequire(path.join(root,'package.json'));
  for(const name of ['express','cors','socket.io','pdfkit','better-sqlite3','sharp'])require.resolve(name);
  const Database=require('better-sqlite3');
  const db=new Database(':memory:');
  try {db.exec('CREATE TABLE probe(id INTEGER)');db.prepare('INSERT INTO probe VALUES (1)').run();if(db.prepare('SELECT id FROM probe').pluck().get()!==1)throw new Error('Native SQLite probe failed.');}
  finally {db.close();}
  const sharp=require('sharp');
  const png=await sharp({create:{width:2,height:2,channels:3,background:'#274c9e'}}).png().toBuffer();
  if((await sharp(png).metadata()).width!==2)throw new Error('Native Sharp probe failed.');
}

if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(import.meta.filename)) {
  try {
    const root=path.resolve(import.meta.dirname,'..');
    const runtimeOnly=process.argv.includes('--runtime-only');
    const manifest=verifyRelease(root,{all:!runtimeOnly,exact:!runtimeOnly});
    await probeRuntime(root);
    console.log((runtimeOnly?'RELEASE_RUNTIME_VERIFIED':'RELEASE_FILE_HASHES_PASSED')+' '+Object.keys(manifest.files).length+' manifest files');
  } catch(error){console.error('NexTrade verification failed: '+error.message);process.exitCode=1;}
}
