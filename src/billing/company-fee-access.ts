import type Database from 'better-sqlite3';

export function hasCompanyFee(db: Database.Database, organization: string | null | undefined) {
  return Boolean(organization && db.prepare('SELECT 1 FROM billing_fee_agreements WHERE organization_id=? LIMIT 1').get(organization));
}
