import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';

const root=path.resolve(import.meta.dirname,'..');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'nextrade-clean-'));
const evidence=path.join(root,'qa-results');
fs.mkdirSync(evidence,{recursive:true});
try {
  for(const name of ['src','client','scripts','tests','package.json','package-lock.json','vite.config.ts','tsconfig.json']) {
    fs.cpSync(path.join(root,name),path.join(directory,name),{recursive:true,filter:file=>path.basename(file)!=='output'});
  }
  fs.symlinkSync(path.join(root,'node_modules'),path.join(directory,'node_modules'),process.platform==='win32'?'junction':'dir');
  const temp=path.join(directory,'tmp');fs.mkdirSync(temp);
  const result=spawnSync(process.execPath,['scripts/release-check.mjs'],{
    cwd:directory,encoding:'utf8',timeout:1200000,maxBuffer:16*1024*1024,windowsHide:true,
    env:{...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,APP_BASE_URL:'http://localhost:3000',
      DATABASE_PATH:':memory:',SMTP_USER:'',SMTP_PASS:'',RESEND_API_KEY:'',ADMIN_INITIAL_PASSWORD:'',ADMIN_INITIAL_EMAIL:''}
  });
  const raw=(result.stdout || '')+'\n'+(result.stderr || '');
  const log=raw.replace(/([?&](?:token|key)=)[^\s"&#]+/gi,'$1[redacted]').replace(/\b(?:ctok_|nta_sess_)[\w-]+/g,'[redacted]');
  fs.writeFileSync(path.join(evidence,'execution.log'),log);
  const skipped=/^(?:SKIP[: ]|\s*Tests\s+.*\d+ skipped)/m.test(log);
  const exitCode=result.error || result.status!==0 || skipped ? 1 : 0;
  const summary={time:new Date().toISOString(),node:process.version,platform:process.platform,arch:process.arch,
    exitCode,runnerExitCode:result.status,skipped,error:result.error?.message,logSha256:createHash('sha256').update(log).digest('hex'),
    checks:log.split(/\r?\n/).filter(line=>/^(?:PASSED |FAILED |\s*Test Files\s|\s*Tests\s|SUCCESS|COMPLETE|PASS [0-9]+ Browser)/.test(line))};
  fs.writeFileSync(path.join(evidence,'execution.json'),JSON.stringify(summary,null,2));
  console.log(summary.checks.join('\n'));
  process.exitCode=exitCode;
} finally {
  const modules=path.join(directory,'node_modules');
  if(fs.lstatSync(modules,{throwIfNoEntry:false})?.isSymbolicLink())fs.unlinkSync(modules);
  fs.rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}

