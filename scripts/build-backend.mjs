import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fingerprint} from './build-fingerprint.mjs';

const root = process.cwd();
const marker = 'dist/.nextrade-backend-fingerprint';
const ignored = new Set([marker, 'dist/client', 'dist/client.prebuild.backup']);
const inputs = ['src','tsconfig.json','package.json','package-lock.json','dist'];
const verify = process.argv.includes('--verify');
if (!verify) {
  const result = spawnSync(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--listEmittedFiles'],{
    cwd:root,encoding:'utf8',windowsHide:true
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write((result.stdout ?? '') + (result.stderr ?? ''));
    process.exit(result.status ?? 1);
  }
  const emitted = new Set();
  for (const line of result.stdout.split(/\r?\n/).filter(Boolean)) {
    if (line.startsWith('TSFILE: ')) emitted.add(path.resolve(line.slice(8)));
    else console.log(line);
  }
  if (result.stderr) process.stderr.write(result.stderr);
  function checkEmitted(relative) {
    if (ignored.has(relative)) return;
    const item = path.join(root,relative);
    if (fs.statSync(item).isDirectory()) {
      for (const name of fs.readdirSync(item)) checkEmitted(relative + '/' + name);
    } else if (relative.endsWith('.js') && !emitted.has(item)) {
      throw new Error('Stale compiled backend file: ' + relative + '. Build into a clean directory.');
    }
  }
  checkEmitted('dist');
}
if (!fs.existsSync('dist/index.js')) throw new Error('Compiled backend entry point is missing.');
const expected = fingerprint(root, inputs, ignored);
if (verify) {
  if (!fs.existsSync(marker) || fs.readFileSync(marker,'utf8').trim() !== expected) {
    console.error('Compiled backend or its sources differ from the verified build. Restore the tested dist or rebuild from source.');
    process.exit(1);
  }
} else {
  fs.writeFileSync(marker,expected+'\n');
}
console.log('Backend fingerprint verified.');
