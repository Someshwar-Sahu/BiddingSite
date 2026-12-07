import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';

export function fingerprint(root, inputs, ignore = new Set()) {
  const hash = createHash('sha256');
  function visit(relative) {
    if (ignore.has(relative)) return;
    const target = path.join(root, relative);
    if (fs.statSync(target).isDirectory()) {
      for (const name of fs.readdirSync(target).sort()) visit(relative + '/' + name);
      return;
    }
    const bytes = fs.readFileSync(target);
    hash.update(JSON.stringify([relative, bytes.length]));
    hash.update(bytes);
  }
  for (const input of inputs) visit(input);
  return hash.digest('hex');
}
