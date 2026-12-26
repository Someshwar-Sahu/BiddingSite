import fs from 'node:fs';
import path from 'node:path';
import {root,readConfig,managedFile,sqlite,openDatabase} from './windows-operations-config.mjs';
import {digest,regularFiles} from './release-integrity.mjs';

try {
  if(!process.argv[2])throw new Error('Provide the verified backup directory created by backup-nextrade.cmd.');
  if(fs.existsSync(managedFile))throw new Error('Stop the managed application before restoring.');
  const config=await readConfig();
  for(const file of [config.database,config.database+'-wal',config.database+'-shm',config.database+'-journal'])
    if(fs.existsSync(file))throw new Error('The destination database or sidecar already exists. Choose an empty deployment path.');
  const backup=fs.realpathSync(process.argv[2]);
  const record=JSON.parse(fs.readFileSync(path.join(backup,'backup.json'),'utf8'));
  if(record.kind!=='standard-backup-v1'||record.database!=='nextrade.sqlite'||record.sqliteIntegrity!=='ok'||!record.files||!record.files[record.database]||!Array.isArray(record.reports)||record.reports.some(name=>!['storage/reports','data/reports'].includes(name)))
    throw new Error('This is not a hashed, verified NexTrade backup. Create a new backup with the current launcher.');
  const actual=regularFiles(backup).filter(file=>file!=='backup.json');
  if(actual.length!==Object.keys(record.files).length||actual.some(file=>!Object.hasOwn(record.files,file)||digest(path.join(backup,file))!==record.files[file]||file!==record.database&&!record.reports.some(name=>file.startsWith(name+'/')&&file.toLowerCase().endsWith('.pdf'))))
    throw new Error('Backup hashes or contents differ.');
  const Database=await sqlite();
  const source=openDatabase(Database,path.join(backup,record.database));
  try {if(source.pragma('integrity_check',{simple:true})!=='ok')throw new Error('Backup SQLite integrity check failed.');}
  finally {source.close();}
  for(const name of record.reports)if(fs.existsSync(path.join(root,name)))throw new Error('Destination report directory already exists. Restore into an unused installation.');
  for(const name of ['storage','data'])if(fs.existsSync(path.join(root,name))&&fs.realpathSync(path.join(root,name))!==path.join(root,name))throw new Error('Restore requires ordinary document directories in the intended installation.');
  fs.accessSync(path.dirname(config.database),fs.constants.R_OK|fs.constants.W_OK);
  // Restore only listed documents, then the database. No destination replacement.
  for(const file of actual.filter(file=>file!==record.database)) {
    const target=path.join(root,file);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(path.join(backup,file),target,fs.constants.COPYFILE_EXCL);
    if(digest(target)!==record.files[file])throw new Error('Restored document hash mismatch.');
  }
  fs.copyFileSync(path.join(backup,record.database),config.database,fs.constants.COPYFILE_EXCL);
  if(digest(config.database)!==record.files[record.database])throw new Error('Restored database hash mismatch.');
  console.log('VERIFIED_BACKUP_RESTORED '+config.database);
  console.log('Run start-nextrade.cmd to apply safe startup migrations. Preserve the original backup.');
} catch(error){console.error('NexTrade restore: '+error.message);process.exitCode=1;}
