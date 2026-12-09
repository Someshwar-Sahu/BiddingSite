# Billing Phase 0 compatibility · 8 December 2026

Status: draft for owner review. Current root checkout evidenced by owner output at `3470ebf9102d46bcf2a2eef104c5fa9eb6dce520`. No tracked changes were reported at baseline capture. Root lockfile Git blob `f6d04d640961ce5c4f4d33191d217b4b1e2ab669`. Prior ZIP SHA-256 matches R00. The candidate contains the browser test. The root lacks that test and ignores `tests/`. Owner-run automated baseline is green across the suite retry and focused browser run on unchanged application source. Manual acceptance remains pending. See IMPLEMENTATION_PROGRESS.md.

| ID | Classification | Current source evidence and implication | Acceptance |
| --- | --- | --- | --- |
| R00 | Compatible extension | `package.json`, `src/index.ts`, `src/report-generator.ts:238` and the five React entry points provide the baseline. Preserve bid and supplier semantics. Billing uses separate service obligations and no payment integration. | A00, A22 |
| R01 | Decision required | `src/server.ts`, `src/db.ts:3`, `src/auth.ts:101`, route and socket map below. Owner baseline and policy review remain open. | A00 |
| R02 | Modification required | `admin-companies.routes.ts` creates a company and emails setup. Account status derives from active customer credentials. `auth.routes.ts:157,291,333` handles login and organization or teammate activation. `server.ts` and CustomerApp fall back to dashboard. Redirect pre-agreement users to negotiation after authentication and guard operational APIs, deep links and sockets. Preserve activation and session recovery. | A02, A03 |
| R03 | Conflict | `customer-requests.routes.ts:186,257` uses the company email for team administration and physically deletes employee rows. At lines 746, 1085 and 1343 current mutation scope is company-based. `db.ts:63,128,158` has tenant ownership without an assignee on those records. Preserve the existing team administrator rule and current company reads. Add immutable creator/actor and separately reassignable responsibility, deactivate instead of deleting an actor needed for audit, and prevent stale mutations. | A03 |
| R04 | Compatible extension | `db.ts:14,84,102` has organizations and REAL bid amounts. Add company agreements, versioned offers and integer paise independently from auction prices. | A04 |
| R05 | Missing capability | `clock-ticker.ts:7` manages auction time only. Persist fee and offer deadlines and resolve against one server clock. Renew the existing fee after an empty window. Preserve ongoing negotiations and accrued rights. | A05, A13 |
| R06 | Conflict | Direct create inserts operational auction and invites in `admin-auctions.routes.ts:264–370`. Conversion at `customer-requests.routes.ts:1441–1604` can insert live and creates invitations in its transaction. Stage drafts separately and publish once only after all gates pass. Preserve spec approval invalidation at lines 1142 and 1306. | A06, A07 |
| R07 | Compatible extension | `email-service.ts:246` provides delivery. The offline simulator at 303–315 prints links and reports success. Keep finance links out of it and use redacted structured delivery evidence. Manual bank verification needs a versioned instruction record, claim intake and admin reconciliation. | A08, A10, A11 |
| R08 | Decision required | `db.ts:102` is the bid ledger. Add inbound cash, confirmed withholding, excess, correction and remaining liability records with idempotency and no payment-derived bid edits. Settle due-date and grace policy with owner. | A08, A09, A13 |
| R09 | Conflict | `clock-ticker.ts:15–44`, `auction-repository.ts:33` and public/dashboard reads close by timestamps. Credit hold must prevent timer activation and expiry on held scheduled auctions even on reads. Preserve already-funded starts, live rooms and earned report access. | A07, A12, A13 |
| R10 | Conflict | `admin-auctions.routes.ts:158–213` only accepts end, extend and cancel. Cancellation currently closes lots, persists audit and emits the admin reason to the auction room. Add atomic cutoff and eligibility, invite invalidation and vendor notices after commit. Emit vendor-safe operational reason separately. | A14–A16 |
| R11 | Missing capability | No pass model in `db.ts`. Add one company entitlement per verified eligible lineage and conditional reservation, consumption, restoration and refund lock. | A15, A16 |
| R12 | Missing capability | No refund ledger in `db.ts`. Build manual processing and outgoing reference reconciliation with protected completion. Preserve each transition and entitlement lock. | A16, A17 |
| R13 | Modification required | `auction-invitations.ts:20`, `public.routes.ts:123,353,435,499` issue or consume procurement links with different rights. Finance needs its own digest, scope and revocation with minimal output, safe rate limits and no session privileges. Reuse origin and response hardening from `server.ts`. | A11 |
| R14 | Conflict | `notifications.ts:35,64–69,134–228` uses realm and organization, with per-user read/dismissal. `auction-socket.ts:46–109,169–209` revalidates org and realm rooms. Add materialized recipient IDs and server-side user socket delivery. Keep separate operational refresh events free of finance data. | A18 |
| R15 | Compatible extension | `auth.ts:25,101,235` supplies salted scrypt, active realm validation and Admin identity. Auth login limiter is process-local in `auth.routes.ts:27`. Persist PIN lockout across sessions/restarts and authorize only the submitted action and exact payload. Vendor PIN and admin login remain separate. | A17 |
| R16 | Compatible extension | `AdminApp.tsx:100`, `CustomerApp.tsx:74`, SearchBar, ConfirmModal, NotificationBell and theme.css provide routing and UI patterns. Add searchable company/employee/contact controls, billing navigation and accessible confirm/error states. Express must serve direct navigation too. | A21 |
| R17 | Compatible extension | `pdf-storage.ts:8,15,28` provides scoped atomic storage with Windows retry. Existing generators are procurement documents. Use immutable billing snapshots, separate financial access and CSV sanitization. Preserve procurement reports. | A19, A22 |
| R18 | Modification required | Auction commercial terms already appear in the wizard and VendorBiddingApp, and the settlement disclaimer is in `report-generator.ts:238`. These address procurement. Add versioned platform terms and acceptance for company agreement and individual obligation, with prior rights preserved. | A20 |
| R19 | Compatible extension | `db.ts:3–11,381` enables WAL, foreign keys and transactional initialization. Existing tender and employee deletion paths require retention-safe handling. Use additive versioning, bounded money, conditional writes, durable non-cascading history, and explicit isolated migration/restore. | A01, A03, A07–A19 |
| R20 | Modification required | `scripts/release-check.mjs` enumerates 18 local regressions with fresh typechecks/builds and `scripts/qa-all.mjs` stages source/tests. Recovered source and owner baseline suite evidence are available. Billing cases are mapped in ACCEPTANCE_MATRIX.md. | A00–A22 |
| R21 | Decision required | Existing company-based authority, pre-agreement landing, and direct launch differ from v2. Use DECISION_LOG.md for policy choices. Resolve finance timing, credit holds and recovery before finalizing the corresponding schema/state design. | A00 |
| R22 | Already supported as workflow | Existing release tooling is reusable. Owner runs all verification, Git and release commands. Sign-off, source freeze and two-pass maximum are enforced in the phase plan. | A22 |

## Operational entry points

| Entry | Required behavior |
| --- | --- |
| Customer dashboard/profile, facility/pool/category/team writes, amendment and tender requests | Apply initial agreement restriction at backend route groups and explicitly allow account recovery and negotiation. Company-wide visibility after agreement. Apply assignment to tender edits, approval and amendment creation. |
| Admin direct create/edit, pending tender convert, Admin amendment approval | Stage scope, specs, vendor selections and schedule without operational links. Recheck company, active assignee, spec version, accepted quote and funding at publication and reschedule. Make launch retry-safe. Renegotiated quotes do not replace valid prior obligations until accepted. |
| Admin manual invite, dashboard-generated observer links, link refresh in edit/extend/amendment/anti-sniping | Converge on common invite authorization. Skip preauthorization writes and held room access. Preserve invitation history and expiry/rotation semantics. |
| Ticker, scheduled expiry during dashboard/room/report reads, manual control | Gate scheduled-to-live and scheduled expiry in the same transaction as an authoritative state check. Held missed-start auctions need explicit rescheduling after clearance. Preserve existing live completion and audited controls. |
| Observer HTML, vendor HTML aliases, room-state, vendor tenders and Socket.IO join/rejoin/seat/submit | Check operational entitlement in each path, including reconnect and revoked membership. Never serialize commercial data to vendor or observer. |
| Admin and customer settlement PDF, public settlement PDF, vendor certificate | Retain current terminal and procurement identity rules while preventing stale held drafts from becoming terminal via a read. Overdue does not hide earned PDFs. Financial documents use separately authorized endpoints. |
| Admin tender deletion, team removal and vendor operations | Preserve business history and identities for commercial records. Recheck pending assignments/contacts, clear sessions, revalidate relevant sockets. Preserve supplier KYC and link revocation. |

## Notification recipients

| Event | Recipients and delivery |
| --- | --- |
| Existing buyer activation and teammate activation | Intended invitee email only. Preserve setup and login. |
| Existing new/edited tender, buyer sign-off and amendment request | Admin operations. Preserve authorized deep links. |
| Existing tender revision/rejection/conversion, amendment decision and auction update/cancel/end | Assigned employee email and private in-app alert where applicable. Company-wide operational refresh stays payload-minimal. |
| KYC, onboarding/OTP, invite, postponement/cancellation | Intended eligible supplier. Preserve OTP and KYC channels. Vendor operation notice includes schedule/status and safe operational reason only. |
| Fee offer/counteroffer or acceptance requested | Selected active billing contacts for buyer action. Admin operations for customer responses. |
| Accepted company agreement, contact designation and credit/policy/overdue restrictions | Active company members and applicable Admin operations. Avoid sending individual claim details in company-wide alerts. |
| Individual quote, schedule, UTR submit/decision and bank instruction revision | Responsible employee. UTR submit also reaches Admin. Bank changes reach affected unpaid records' authorized recipients and invalidate old capabilities. |
| Upcoming due, overdue, refund and pass events | Responsible employee, relevant active billing contacts and Admin where action is required. Company-wide notice for separate overdue restriction. Exact refund/pass authority awaits decision. |

Persist intended recipients and logical event keys with the state transition. Resolve active eligibility on delivery and read. Persist attempts, retry without duplicating the business operation, deduplicate overlaps, and require session revalidation. An SMTP acknowledgment may be ambiguous, so delivery retries track attempts without promising that external mail can never duplicate.

## Manual follow-up

PHASE_0A_CORRECTIONS.md records the owner findings P0-01–P0-09, identity trace, exact compatibility gaps and focused evidence plan. Same-name tenant leakage and the reported early start remain unverified. The v2 authorization decisions were supplemented by the recorded owner decisions.

0A.1 owner verification passed in the automated suite and did not reproduce the original disclosure manually. The source trace confirmed two observer paths and a UI discovery gap for the existing invitation endpoint, plus a frontend-only unread synchronization defect. Phase 0A correction notes record the exact observer assertions and remaining manual checks.

The follow-up closed the remaining manual checks. Owner accepted 0A.1 after the nine-check isolated run, the two browser follow-up journeys and 20/20 final manual checks. Public buyer self-registration remains the confirmed gap for 0A.2. Implementation is authorized after owner confirmation of the 0A.1 commit.

### 0A.2 manual discoveries

`customer-registration.routes.ts` previously used a uniform 202 for insertion, existing account, pending duplicate or per-address throttling. The receipt cannot establish insertion. A read-only inspection of the marked synthetic manual database found zero queue rows and no contemporaneous request metadata identifying the submitted address or instance. The earlier isolated Chromium run had observed successful insertion and Admin review. The reported manual cause remains unconfirmed. Retest both fresh insertion and privacy-preserving duplicate handling on the same build and database instance.

`tender_requests.created_by_user_id` is an authorship reference used by the managed-employee access rules. Converted auctions can be traced through `converted_auction_id`. Direct auctions and older records may have no attributable employee. A transfer feature here would rewrite authorship or guess current responsibility. The corrected Admin lifecycle blocks normal deactivation when current work cannot be safely resolved, allows separately audited emergency revocation, and keeps the work discoverable. Phase 2 adds durable assignment and transfer. The separate public registration session does not join procurement authorization or notification scope. Billing setup restrictions remain separate.

The 0A.3 conversion boundary now evaluates versioned buyer approval, explicit Admin review and the current schedule inside the write transaction. Issuing eligible invitations follows successful scheduled conversion. Actual launch remains in the existing ticker. Financial authorization must be added independently before conversion or launch as required by the billing phase. A billing hold that outlasts the accepted start requires an authorized replacement schedule. This checkpoint does not implement that gate.


### 0A.3 checkpoint disposition

Tender approval and schedule conversion, focused UI refinements, and amendment review and history are verified and owner-approved on the final `phase0a3-amendments-7uQdab` stage. Admin Edit Auction currently reuses `client/src/admin/pages/AuctionBuilder.tsx` in edit mode. This is compatible with current operations and accepted for 0A.3. A dedicated or structured edit interface is deferred to Phase 9, with Phase 10 integrated verification. The owner-run 0A.3 Git checkpoint gates application changes for 0A.4.


The owner accepted 0A.4 on `phase0a4-schedule-Cd9NZk`, closing the four preliminary compatibility checkpoints. That accepted source and build are the pre-billing baseline. The existing scheduler, approval flow and procurement operation continue unchanged by billing during the foundation phase. The owner-run 0A.4 commit gates Phase 1 application edits.


The owner confirmed `95cad29` as the final 0A.4 checkpoint. Phase 1 extends the same SQLite startup transaction with new company-scoped billing storage. Procurement tables gain supporting organization-key indexes, and existing rows are left intact. Billing draft changes use the existing session validator plus explicit active Admin revalidation within the write transaction. Customer billing authority, notification targeting and all externally accessible financial workflows remain in their approved phases.


### Phase 1 quotation supplement compatibility

The accepted foundation supports the new requirements through additive extensions. `billing_obligations` owns immutable organization identity. `billing_quote_versions` provides a unique obligation, organization and revision key for issuance snapshots. `billing_quote_acceptances` references that exact key and supplies a separate acceptance relation for versioned bank instruction history. A bank-free issuance snapshot and an accepted-document variant can coexist without updating existing quote rows. Independent issuer and company billing revisions can be referenced by future snapshots without modifying organizations, employees or procurement contacts. Explicit effective legal/tax settings apply prospectively, and historical documents use frozen values. No foundational schema change or procedure re-run was needed.
