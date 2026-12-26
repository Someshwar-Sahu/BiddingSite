# NexTrade Standard implementation plan

Draft · 25 December 2026 · Read PROGRESS.md and DECISIONS.md before each phase. Develop against the independent Standard checkout. Use the public name NexTrade Auctions.

## Phase 0 — Establish the independent baseline

1. Owner creates the clone with the guarded CMD in PROGRESS.md. Verify full commit, branch, remote and working directory. Keep the five new documents together under docs/standard. Historical root plans belonged to Advanced.
2. Inventory the actual clone. Compare 95cad29 with relevant later changes only. Record supported, missing, changed and conflicting behavior by requirement. Confirm role/access, lifecycle transitions, socket payloads, outcomes, schema and report generation. Inspect the old ZIP only as a behavior reference. Its .env, database, generated files and PDFs stay out of the new checkout.
3. Recover matching tests and fixtures from the pre-billing QA stages or protected archives. Identify the actual 0A.4 runner, test versions, dependencies, local mail capture, browser and PDF tools. Later working tests may assume billing. Compare and preserve their original purpose. Record missing sources explicitly. Keep durable local test source separate from generated evidence under the existing ignore policy.
4. Prepare isolated owner-run baseline commands using inspected lockfile and Windows runtime requirements. Use private Standard QA directories, disposable SQLite, loopback, a free port and captured mail. Inspect all inherited absolute paths before using runners. No shared mutable dependency trees or junction to Advanced QA. Verify actual build, tests, migration and buyer/vendor workflows. Record results including failures.
5. Reconcile decisions, source map, dependencies, test cases and baseline limitations. Freeze scope with owner approval before application edits. Do not point either installation at the other's database.

## Delivery sequence

Phase 2 first correction (D12) · Clear protected views and redirect tabs sharing a signed-out session to their own portal login. Handle confirmed session expiry and browser history restoration. Keep unrelated sessions independent. Verify across Admin, Customer and Vendor before scheduling work. Network interruption alone must preserve reconnect behavior.

| Phase | Requirements | Deliverable and acceptance |
|---|---|---|
| 1 | R01–03 | Onboarding through procurement, employee responsibility, secure targeted notifications. Demonstrate two companies and multiple employees. |
| 2 | R04–07 | Tender/direct scheduling, atomic edits and amendments up to start, postponement and vendor updates. Demonstrate missed-start handling and races. |
| 3 | R08–11 | Preserve vendor security, add bid visibility modes, authenticated live monitoring and durable attendance. Apply D04 and D07 as delegated on 26 December 2026. |
| 4 | R12–15 | End/cancel, repeat workflows, factual results, reliable report generation and recipient links. Show original and repeat side by side. |
| 5 | R16–18 | Admin → Auction Register. D03 resolved. Filter by scheduled IST dates, review evidence, record cumulative receipts and export matching rows. Verify independent procurement. New register_revisions and deadline_extensions tables migrate transactionally. Historical extensions cannot be reconstructed beyond available evidence. Keep matching pre-upgrade backup and prior build for rollback, preserving subsequent revisions separately. |
| 6 | R19–20 | Complete navigation, Help and terms review. Adapt Windows management tools, recovery and packaging for independent installations. |
| 7 | All | Freeze approved source and acceptance scope. Owner runs consolidated release, extracted runtime, backup/restore and host checks. One targeted repair cycle and second full pass maximum without further authorization. Separate owner acceptance and deployment decisions. |

Deliver each feature with permissions, UI, focused tests and relevant text updates. Before schema changes use additive migrations, isolated snapshots, verified backups and restore rehearsal. Keep operations atomic, never send mail or write PDFs inside a database transaction. Persist retryable side effects. No retroactive invented attendance or money values.

## Phase 0 baseline reconciliation at 95cad29

| IDs | Evidence and delivery gap |
|---|---|
| R01–03 | Retain admin-companies.routes.ts, customer-registration.routes.ts:33–143, employee-access.ts and direct dashboard activation. customer-requests.routes.ts:78–83 still permits broad edits for unmanaged buyers. notifications.ts:64–69, 136–159 has organization delivery with per-user state. Add same-company active assignment, audited transfer, user-specific API and socket filtering, durable email and revocation. Compare responsibility.ts and notification-outbox.ts from Advanced, adapting the runtime-config dependency independently. |
| R04–07 | Retain version checks, review and conversion in customer-requests.routes.ts:947–1078. Admin direct creation defaults missing start to now at admin-auctions.routes.ts:289. Edit guard at 406 and amendments.routes.ts:32–40 lock at wall-clock start. clock-ticker.ts:38–49 can start a scheduled event after restart or expire it. No separate early-start action in the inspected control handler. Implement D06 once approved, including bid and socket checks, atomic edits, vendor notices and waiting-room updates. Old docs.zip admin edit code is a reference only. |
| R08–11 | Preserve vendor onboarding, KYC, seats and reconnect. Adapt later PIN management and history. auction-repository.ts:104–126 and auction-socket.ts:647–665 expose leading amounts for current bidding. Add Rank Only enforcement, attendance and separate authenticated and anonymous views. Release blocker: external credentials resolve to the same observer role as buyers in public.routes.ts:380–442 and can qualify for the ended settlement PDF at 510–551. External sockets join the identified observer stream at auction-socket.ts:461–462,665. Separate these before sharing externally. |
| R12–15 | Keep distinct cancel/end actions at admin-auctions.routes.ts:174–188 and atomic close. Add linked repeat creation, factual reserve labels instead of sale_completed in auction-outcome.ts:92–93, cancellation history and automatic durable report generation with notices. Existing customer and Admin handlers generate PDFs on request at customer-requests.routes.ts:583 and admin-auctions.routes.ts:934. |
| R16–18 | Build a private Admin register, history and export from auction, lot, bid and invitation data. Existing procurement works without billing. Keep financial data optional and independent from scheduling and reports. |
| R19–20 | Retain verified number and IST controls and five SPAs. Adapt Help, public documents, Windows operations and independent packaging later. Resolve Vite advisory separately before development-server use. Baseline used a test-mode compiled client. |

### Implementation references

- 95cad29: src/routes/admin-auctions.routes.ts:407 locks editing at scheduled time. Coordinate with src/sockets/clock-ticker.ts, amendments and tender conversion. Read actual start and bid state inside the write transaction.
- src/notifications.ts:69 targets organization rooms and :158 joins per-user state. Compare Phase 2 bbff489 responsibility and outbox code before porting selective delivery.
- client/src/vendor/VendorBiddingApp.tsx:118 uses current lowest bid and :319 announces the leading price. Check bid validation, HTTP, socket broadcasts, errors and reconnect snapshots together. Review 8b130fe and 0e149bf for later vendor fixes.
- src/routes/customer-requests.routes.ts:577 restricts settlement to ended events. src/routes/vendor.routes.ts:440 handles cancellation. Inspect report storage and generators before adding attendance or changing labels.
- Compare 6d58f71, 14138bb and 63ff666 selectively for shared controls, exports and operations. Inspect the uncommitted Advanced launcher recovery separately. No wholesale merge of billing migrations, terms, gates or settings.

## Phase boundary

Phase 4 implementation uses the existing Admin builder with a fixed source company, fresh responsibility and schedule selection, server-validated source and one request key per repeat form. Actual starts are recorded at the live transition. New live-to-ended transitions queue a report atomically. The first complete PDF is retained in SQLite with a single targeted notification and email job. Automatic generation retries after a failure or restart. Earlier concluded auctions generate on download without retrospective email. Report storage increases backup size. Use an isolated copy for migration checks and retain the pre-migration database with the matching prior build for rollback.

Phase 2 recovery design (R05–07, R11–12, R20) · Reconcile persisted scheduled and live states before the ticker, expiry, room or bid handlers run. Distinguish a missed start at boot from ordinary ticker latency. Cover scheduled close in auction-repository.ts:33–36, clock-ticker.ts:38–49 and the edit guards. Reuse VendorBiddingApp.tsx:186–205 for reconnect and seat revalidation. Refresh authoritative bids and time before enabling submission. Never replay an unconfirmed bid automatically. Record observed interruption times, marking unknown intervals honestly. A running process cannot prove external access. Apply D11 manual reports and configured public HTTPS checks without changing deadlines.

Record changed files, revision, test hashes, exact CMD, exit codes, evidence paths, owner UI feedback and next step. Rerun affected checks only. Review selective staging before owner commits. Keep the previous production installation and its private settings available for rollback. Use separate production paths, database, tunnel endpoint and port when running both versions concurrently.
