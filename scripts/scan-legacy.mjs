import Database from 'better-sqlite3';
import path from 'node:path';

if (!process.argv[2]) throw new Error('Supply the path to an offline SQLite snapshot.');
const db = new Database(path.resolve(process.argv[2]), {readonly:true,fileMustExist:true});
try {
  db.pragma('query_only=ON');
  const columns = new Set(db.pragma('table_info(vendors)').map(row=>row.name));
  const queries = {
    possiblePhantomSuppliers: "SELECT id FROM vendors WHERE lower(trim(company_name))='authorized supplier'",
    duplicateInvites: "SELECT auction_id,role,vendor_id,count(*) AS count FROM auction_invites WHERE is_revoked=0 GROUP BY auction_id,role,vendor_id HAVING count(*)>1",
    invalidInviteExpiry: "SELECT id FROM auction_invites WHERE julianday(expires_at) IS NULL",
    ambiguousUnregistered: "SELECT id FROM vendors WHERE status='unregistered'" + (columns.has('password_hash') ? ' AND password_hash IS NULL' : '')
  };
  if(columns.has('onboarding_token') && columns.has('onboarding_token_expires_at'))
    queries.invalidActivationExpiry = 'SELECT id FROM vendors WHERE onboarding_token IS NOT NULL AND julianday(onboarding_token_expires_at) IS NULL';
  const report = db.transaction(()=>Object.fromEntries(Object.entries(queries).map(([key,sql])=>[key,db.prepare(sql).all()])))();
  console.log(JSON.stringify(report,null,2));
} finally {db.close();}

