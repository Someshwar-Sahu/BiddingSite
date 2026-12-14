import type Database from 'better-sqlite3';

type DocumentSeries='NTR'|'NTA-ACK'|'NTA-RF';

export function migrateDocumentNumbers(db:Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS billing_document_numbers (
    series TEXT NOT NULL CHECK(series IN ('NTR','NTA-ACK','NTA-RF')),
    year INTEGER NOT NULL,
    number INTEGER NOT NULL CHECK(number>0),
    record_id TEXT NOT NULL,
    reference TEXT NOT NULL UNIQUE,
    PRIMARY KEY(series,year,number),
    UNIQUE(series,record_id)
  ) STRICT;
  CREATE TRIGGER IF NOT EXISTS billing_document_numbers_no_update BEFORE UPDATE ON billing_document_numbers
    BEGIN SELECT RAISE(ABORT,'Financial document references are immutable'); END;
  CREATE TRIGGER IF NOT EXISTS billing_document_numbers_no_delete BEFORE DELETE ON billing_document_numbers
    BEGIN SELECT RAISE(ABORT,'Financial document references are immutable'); END;`);
}

export function issueDocumentNumber(db:Database.Database,series:DocumentSeries,recordId:string,now:number) {
  if (!db.inTransaction) throw new Error('Financial references must be issued in the record transaction.');
  const year=new Date(now).getUTCFullYear();
  const number=Number(db.prepare('SELECT coalesce(max(number),0)+1 FROM billing_document_numbers WHERE series=? AND year=?')
    .pluck().get(series,year));
  const reference=`${series}-${year}-${String(number).padStart(6,'0')}`;
  db.prepare('INSERT INTO billing_document_numbers(series,year,number,record_id,reference) VALUES (?,?,?,?,?)')
    .run(series,year,number,recordId,reference);
  return reference;
}
