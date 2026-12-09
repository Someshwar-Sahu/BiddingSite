import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { validateSession } from '../auth.js';
import { MAX_PAISE, requirePaise } from './money.js';

type DraftInput = {
  organizationId: string;
  operationId: string;
  feePaise: number;
};

type DraftRevision = { obligationId: string; revision: number; feePaise: number };
type DraftChange =
  | (DraftInput & { action: 'draft_created'; tenderId?: string; auctionId?: string })
  | (DraftInput & { action: 'draft_revised'; obligationId: string; expectedRevision: number });

type DraftAudit = DraftRevision & { operationDigest: string };

export class BillingDraftError extends Error {
  constructor(message: string, public readonly status: 400 | 403 | 404 | 409) {
    super(message);
  }
}

export function createBillingDraft(db: Database.Database, adminSessionId: string, input: DraftInput & {
  tenderId?: string;
  auctionId?: string;
}): DraftRevision {
  return writeDraft(db, adminSessionId, { ...input, action: 'draft_created' });
}

export function reviseBillingDraft(db: Database.Database, adminSessionId: string, input: DraftInput & {
  obligationId: string;
  expectedRevision: number;
}): DraftRevision {
  return writeDraft(db, adminSessionId, { ...input, action: 'draft_revised' });
}

function writeDraft(db: Database.Database, adminSessionId: string, change: DraftChange): DraftRevision {
  return db.transaction(() => {
    const session = validateSession(db, adminSessionId, 'admin');
    if (!session || !db.prepare("SELECT 1 FROM platform_users WHERE id = ? AND role = 'admin' AND status = 'active'").get(session.userId)) {
      throw new BillingDraftError('Active Admin authority is required for billing drafts.', 403);
    }

    const { organizationId, action } = change;
    if (typeof organizationId !== 'string' || !organizationId.trim() ||
        typeof change.operationId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(change.operationId)) {
      throw new BillingDraftError('Provide an organization and a valid operation ID.', 400);
    }
    const operationId = change.operationId.toLowerCase();
    const feePaise = requirePaise(change.feePaise, { positive: true });
    const updating = change.action === 'draft_revised';
    const previousRevision = updating ? change.expectedRevision : null;
    const tenderId = updating ? null : change.tenderId ?? null;
    const auctionId = updating ? null : change.auctionId ?? null;

    if (updating && (!Number.isSafeInteger(change.expectedRevision) || change.expectedRevision < 1 || change.expectedRevision >= MAX_PAISE)) {
      throw new BillingDraftError('Provide a valid current quote revision.', 400);
    }
    if (tenderId !== null && auctionId !== null) throw new BillingDraftError('Attach one procurement record when creating a draft.', 400);
    const target = updating ? change.obligationId : tenderId ?? auctionId;
    if ((updating || target !== null) && (typeof target !== 'string' || !target.trim())) {
      throw new BillingDraftError('Provide a valid billing or procurement record ID.', 400);
    }
    const operationDigest = createHash('sha256').update(JSON.stringify([
      action, session.userId, organizationId, feePaise, updating ? change.obligationId : null,
      previousRevision, tenderId, auctionId,
    ])).digest('hex');

    const existing = db.prepare(`SELECT a.operation_digest AS operationDigest, q.obligation_id AS obligationId,
        q.revision, q.fee_paise AS feePaise
      FROM billing_audit_events a
      JOIN billing_quote_versions q ON q.obligation_id = a.obligation_id AND q.organization_id = a.organization_id
        AND q.revision = a.resulting_revision
      WHERE a.organization_id = ? AND a.operation_id = ?`).get(organizationId, operationId) as DraftAudit | undefined;
    if (existing) {
      if (existing.operationDigest !== operationDigest) {
        throw new BillingDraftError('This operation ID was already used for a different billing change.', 409);
      }
      return { obligationId: existing.obligationId, revision: existing.revision, feePaise };
    }

    let obligationId: string;
    if (updating) {
      obligationId = change.obligationId;
      const latest = db.prepare(`SELECT max(revision) AS revision FROM billing_quote_versions
        WHERE obligation_id = ? AND organization_id = ?`).get(obligationId, organizationId) as { revision: number | null };
      if (latest.revision === null) throw new BillingDraftError('Billing draft not found.', 404);
      if (latest.revision !== previousRevision) throw new BillingDraftError('The quote changed. Review the current draft.', 409);
      if (db.prepare('SELECT 1 FROM billing_quote_acceptances WHERE obligation_id = ?').get(obligationId)) {
        throw new BillingDraftError('An accepted quotation requires its replacement workflow.', 409);
      }
    } else {
      if (!db.prepare('SELECT 1 FROM organizations WHERE id = ?').get(organizationId) ||
          (tenderId !== null && !db.prepare('SELECT 1 FROM tender_requests WHERE id = ? AND customer_org_id = ?').get(tenderId, organizationId)) ||
          (auctionId !== null && !db.prepare('SELECT 1 FROM auctions WHERE id = ? AND customer_org_id = ?').get(auctionId, organizationId))) {
        throw new BillingDraftError('Company or procurement record not found.', 404);
      }
      if (db.prepare('SELECT 1 FROM billing_obligations WHERE tender_id = ? OR auction_id = ?').get(tenderId, auctionId)) {
        throw new BillingDraftError('This procurement record already has a billing obligation.', 409);
      }
      obligationId = randomUUID();
      db.prepare('INSERT INTO billing_obligations (id, organization_id, tender_id, auction_id) VALUES (?, ?, ?, ?)')
        .run(obligationId, organizationId, tenderId, auctionId);
    }

    const revision = (previousRevision ?? 0) + 1;
    db.prepare(`INSERT INTO billing_quote_versions (obligation_id, organization_id, revision, fee_paise, created_by)
      VALUES (?, ?, ?, ?, ?)`).run(obligationId, organizationId, revision, feePaise, session.userId);
    db.prepare(`INSERT INTO billing_audit_events (organization_id, obligation_id, actor_id, action, previous_state,
        resulting_state, previous_revision, resulting_revision, operation_id, operation_digest)
      VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?)`)
      .run(organizationId, obligationId, session.userId, action, updating ? 'draft' : null, previousRevision, revision, operationId, operationDigest);
    return { obligationId, revision, feePaise };
  }).immediate();
}
