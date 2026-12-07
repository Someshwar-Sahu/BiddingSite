import {createHash, randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pipeline} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';

// The readable download name is independent of the exact, case-sensitive database identity.
export function scopedReportPath(directory: string, filename: string, ...identity: string[]): string {
  const scope = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return path.resolve(directory, scope, filename);
}

// Windows can briefly deny replacement while another download or rename holds a handle.
// Keep the prior file intact and surface the original filesystem error if the lock persists.
async function publishPdf(staging: string, target: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(staging, target);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') || attempt >= 5) throw error;
      await delay(20 * 2 ** attempt);
    }
  }
}

export async function writePdfAtomically(doc: PDFKit.PDFDocument, target: string, render: () => void): Promise<string> {
  await fs.promises.mkdir(path.dirname(target), {recursive:true});
  const staging = path.join(path.dirname(target), '.pdf-' + randomUUID() + '.tmp');
  const written = pipeline(doc, fs.createWriteStream(staging, {flags:'wx'}));
  try {
    render();
    doc.end();
    await written;
    await publishPdf(staging, target);
    return target;
  } catch (error) {
    doc.destroy();
    await written.catch(() => {});
    throw error;
  } finally {
    await fs.promises.rm(staging, {force:true});
  }
}
