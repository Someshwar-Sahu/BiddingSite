import fs from 'fs';
import path from 'path';
import { parseEnv } from 'node:util';

/**
 * Lightweight, zero-dependency environment variable loader (.env)
 * Automatically populates process.env at server startup.
 */
export function loadEnv(filePath: string = '.env'): void {
  try {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) return;

    for (const [key,value] of Object.entries(parseEnv(fs.readFileSync(resolved,'utf8'))))
      if (process.env[key]===undefined) process.env[key]=value;
  } catch (err) {
    console.warn('Unable to load the local environment file.');
    throw err;
  }
}

