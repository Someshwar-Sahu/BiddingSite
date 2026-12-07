/** Full local release regression runner. Does not modify production data.
 * Reuses the user's existing node_modules and requires no extra packages.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const node=process.execPath;
const testNames=[
 'end-to-end.smoke.mjs',
 'onboarding-regression.mjs',
 'report-regression.mjs',
 'report-access-regression.mjs',
 'security-business-regression.mjs',
 'release-regression.mjs',
 'load-property-regression.mjs',
 // Release follow-up: mid-session role changes, scoped status events, and
 // immediate supplier KYC/deactivation revocation are security invariants.
 'rejoin-security-regression.mjs',
 'auction-event-scope-regression.mjs',
 'vendor-revocation-regression.mjs',
 'auction-expiry-regression.mjs',
 'extended-hardening-regression.mjs',
 'http-workflow-regression.mjs',
 'realm-contract-regression.mjs',
 'browser-acceptance.mjs',
 'https-regression.mjs',
 'legacy-snapshot.mjs',
 'build-integrity-regression.mjs',
];
let failed=false;
function run(label,args,cwd=root){
 console.log(`\n========== ${label} ==========`);
 const p=spawnSync(node,args,{cwd,timeout:180000,stdio:'inherit',env:{...process.env,SMTP_USER:'',SMTP_PASS:'',RESEND_API_KEY:''},windowsHide:true});
 if(p.error || p.status!==0){console.error(`FAILED ${label}: ${p.error?.message || p.status}`);failed=true;}
 else console.log(`PASSED ${label}`);
 return !p.error && p.status===0;
}
const tsc=path.join(root,'node_modules/typescript/bin/tsc');
const vitest=path.join(root,'node_modules/vitest/vitest.mjs');
if(!fs.existsSync(tsc)) {console.error('Missing original TypeScript module. Keep your existing node_modules.');process.exit(1);}
if (!run('Backend type safety',[tsc,'--noEmit']) || !run('Frontend type safety',[tsc,'-p','client/tsconfig.json','--noEmit'])) process.exit(1);
if (!run('Fresh backend build',[path.join(root,'scripts/build-backend.mjs')]) || !run('Fresh React client build',[path.join(root,'scripts/ensure-client-build.mjs'),'--force'])) process.exit(1);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nextrade-release-'));
try {
 // Generated test PDFs go to an ISOLATED directory, never your live reports.
 const dest=path.join(temp,'dist/client');
 fs.mkdirSync(path.dirname(dest),{recursive:true});
 fs.cpSync(path.join(root,'dist/client'),dest,{recursive:true});
 for(const f of testNames){run(`Regression suite: ${f}`,[path.join(root,'tests',f)],temp);}
 // Vitest includes the project's original unit/integration suites.
 // Run from the project, with workdir redirected when possible to preserve fixtures.
 if(fs.existsSync(vitest))run('Vitest unit/integration suite',[vitest,'run','--root',root],temp);
 else {console.warn('SKIPPED Vitest: module not present in installed dependencies.');failed=true;}
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log(failed?'\nRELEASE CHECK FAILED — inspect failures above.':'\nRELEASE CHECK PASSED for all available local suites.');
process.exitCode=failed?1:0;
