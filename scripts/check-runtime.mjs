/** Safe, offline preflight: npm start invokes this automatically before launching. */
import fs from 'node:fs';
import process from 'node:process';
import Database from 'better-sqlite3';

const fail = message => { console.error(`\nNexTrade start-up check failed: ${message}\n`); process.exitCode = 1; };
const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  fail(`Node.js 22 or newer is required (found ${process.versions.node}). Install Node.js 22 LTS or newer.`);
} else if (!fs.existsSync('dist/index.js') || !fs.existsSync('dist/client/vendor.html') ||
           !fs.existsSync('dist/client/admin.html') || !fs.existsSync('dist/client/assets')) {
  fail('Compiled application is incomplete. Copy the complete ZIP, including the dist folder.');
} else {
  try {
    const db = new Database(':memory:');
    db.prepare('SELECT 1').get();
    db.close();
    console.log(`NexTrade preflight OK: Node ${process.versions.node}, ${process.platform}/${process.arch}, SQLite and frontend present.`);
  } catch (error) {
    fail(`Native SQLite module cannot load on ${process.platform}/${process.arch}: ${error.message}. Use the matching Node.js and OS architecture, or reinstall dependencies on that machine.`);
  }
}
