/** Ensure the React build corresponds to the delivered source.
 * This script preserves the previous build on failure and uses only already
 * installed dependencies; it never runs npm install or deletes node_modules.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fingerprint} from './build-fingerprint.mjs';
import {spawnSync} from 'node:child_process';

const root=process.cwd();
const bundle=path.resolve(root,'dist/client');
const marker=path.join(bundle,'.nextrade-ui-source-fingerprint');
const assetMarker=path.join(bundle,'.nextrade-ui-assets-fingerprint');
const fingerprintAssets=()=>fingerprint(root,['dist/client'],new Set([
  'dist/client/.nextrade-ui-source-fingerprint','dist/client/.nextrade-ui-assets-fingerprint'
]));
const desired=fingerprint(root,['client','vite.config.ts','package.json','package-lock.json','src/routes/public.routes.ts','src/auction-rules.ts']);
const have=fs.existsSync(marker)?fs.readFileSync(marker,'utf8').trim():'';
function completeBundle() {
  return ['index.html','vendor.html','customer.html','admin.html','observer.html'].every(name=>{
    const html = path.join(bundle,name);
    if (!fs.existsSync(html)) return false;
    const contents = fs.readFileSync(html,'utf8');
    const assets = [...contents.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match=>match[1]);
    return assets.some(asset=>asset.endsWith('.js')) && assets.some(asset=>asset.endsWith('.css')) &&
      assets.every(asset=>fs.existsSync(path.join(bundle,asset)) && fs.statSync(path.join(bundle,asset)).size>0);
  });
}
if(process.argv.includes('--force') || have!==desired || !completeBundle() || !fs.existsSync(assetMarker) || fs.readFileSync(assetMarker,'utf8').trim()!==fingerprintAssets()){
  const vite=path.join(root,'node_modules/vite/bin/vite.js');
  if(!fs.existsSync(vite)) {
    console.error('Missing Vite in existing node_modules. Keep the verified node_modules folder.');
    process.exit(1);
  }
  const backup=path.resolve(root,'dist/client.prebuild.backup');
  if(fs.existsSync(backup))fs.rmSync(backup,{recursive:true,force:true});
  if(fs.existsSync(bundle)) fs.cpSync(bundle,backup,{recursive:true});
  console.log('React source changed; building NexTrade admin, customer, vendor and observer pages...');
  const result=spawnSync(process.execPath,[vite,'build'],{cwd:root,stdio:'inherit',windowsHide:true,env:process.env});
  if(result.error || result.status!==0 || !completeBundle()){
    console.error('Frontend build failed. Restoring previous UI files; refusing to run with stale client code.');
    if(fs.existsSync(bundle))fs.rmSync(bundle,{recursive:true,force:true});
    if(fs.existsSync(backup))fs.renameSync(backup,bundle);
    process.exit(result.status||1);
  }
  fs.writeFileSync(assetMarker, fingerprintAssets()+'\n');
  fs.writeFileSync(marker, desired+'\n');
  if(fs.existsSync(backup))fs.rmSync(backup,{recursive:true,force:true});
  console.log('Frontend build verified against source fingerprint.');
}
