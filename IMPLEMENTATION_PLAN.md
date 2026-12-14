# Billing implementation plan · Phase 0 draft

## Data and transaction boundaries

Add versioned migrations for settings/policy, active contact membership, responsibility history, agreements/offers, draft and quote versions, obligations and ledger, finance capabilities/claims, credit reservations, passes/refunds, PIN attempts, terms acceptances and delivery outbox. Use bounded integer paise, immutable snapshots, unique business keys and conditional state transitions inside SQLite write transactions. Keep identities for audit. Commit before mail or PDF work. Checkpoint with a native consistent SQLite backup and restore the prior build with its matching snapshot for rollback. Validate migrations and restore on isolated copies. Existing noncommercial fixtures generate no obligations.

| Flow | Transition and guard |
| --- | --- |
| Company agreement | Restricted → current offer → accepted agreement. Counteroffer/supersede/expiry preserve history. Renew the original fee only after an empty revision window. |
| Quotation | Draft → offered → accepted → cash settled, credit authorized or pass funded. Expired or rejected versions stay historical. Replacement takes effect on explicit reacceptance. |
| Auction | Separate pre-operational draft → authorized scheduled → live/extended → ended or cancelled. Apply common server gate before scheduling, start and invitations. Billing Hold persists separately from auction status. Missed held starts require explicit reschedule. |
| Payment | Claimed → pending verification → rejected or verified. Apply only confirmed cash/TDS. Reverse through an auditable compensating entry. |
| Credit | Reserve during approval, deadline from quote acceptance. Timely pending claims may enter bounded verification grace. Clear capacity and overdue independently. |
| Pass/refund | One available pass or an eligible refund choice per original funded lineage. Conditional reserve, consume, restore or lock. Refund completes only after verified outgoing payout and PIN. |

## Draft authority and restriction matrix

| Actor or restriction | Access |
| --- | --- |
| Active company member | Tenant-scoped views after agreement. Existing company-email account retains team management under current rules. |
| Assignee | Individual edits, spec acceptance and ordinary operational actions under state gates. Individual finance details awaiting agreed authority. |
| Active selected contact | Reply to current company fee offer with one response effective. Additional individual claim, refund and pass permissions pending. |
| Admin | Operational settings, assignment, quote issuance and manual verification. PIN per protected operation. Audit each actor. |
| Finance link | One scoped accepted quote, minimal documents/status and UTR submission. |
| Vendor or observer | Procurement access only. Existing role and invitation checks plus operational entitlement. |
| Before initial agreement | Login, activation, session recovery, terms and negotiation. Block operational preparation and mutations. |
| Fee suspension | Block new cash/credit commitments. Preserve applicable active commitments and negotiated pass rights. |
| Capacity exhausted | Block additional credit only. |
| Overdue | Allow eligible debt settlement, reports, drafts and refunds. Block new payable commitments and new pass redemption. Hold unpaid upcoming events. Preserve funded upcoming and already-live auctions. |
| Security restriction | Always enforce realm, active membership, role, scope and revocation in addition to commercial rules. |

## Phase gates

0. Owner approves compatibility, decisions, requirements and baseline evidence.
1. Add migrations, amount primitives, version and ledger constraints. A01.
2. Assignment and recipient-neutral delivery, plus per-user scope and persistent outbox. A03, A18.
3. Admin settings, dependent selectors and PIN before contact/bank changes. A10, A17, A21.
4. Fee negotiation and restricted onboarding with versioned terms before binding acceptance. A02, A04, A05, A20.
5. Quote and draft lifecycle with shared start/invite enforcement ready before operational linkage. A06, A07, A19.
6. Claims, manual payments/TDS, reversal, finance links and receipt snapshots. A08–A11.
7. Credit reservation, grace, overdue and hold integration. A07, A12, A13.
8. Cancellation, pass and refund transitions. A14–A17.
9. Remaining dashboards/document export, accessibility and completed legal review. A19–A21.
10. Freeze and owner-run acceptance. One full pass and at most one targeted repair and second full pass. A22.

Admin Billing groups obligations, claims, agreements, refunds, passes, audit and settings. Add contextual links in clients and auctions. Customer Billing shows agreements, terms, quotations, settlement, passes and restrictions. The finance page is a minimal standalone scoped view. All lists need loading/empty/error handling, pagination where appropriate, keyboard access and useful deep links. Financial dialogs show amounts, company, records, consequences and exact action before confirmation.

## Preliminary corrections

Before Phase 1, deliver the approved Phase 0A checkpoints in PHASE_0A_CORRECTIONS.md. Stop after each checkpoint for owner execution and approval. Full private delivery and remaining billing assignment integration stay in Phase 2. Keep new financial workflows disabled during corrections.

0A.4 keeps the existing timer and adds clear scheduled and live countdown labels, clear terminal display, IST presentation and compatibility with future Billing Hold. 0A.2 registration and 0A.3 tender scheduling await separate approval.

0A.1 is verified and owner-approved. Upon confirmation of the 0A.1 commit, implement 0A.2 only. Reuse the verified manual fixture database with a pre-start SQLite backup, keep registration and matching Admin review separate from account activation, and pause after focused automated and manual verification. 0A.3 remains separately gated.

The manual follow-up keeps 0A.2 open. Verify the revised public registration and employee lifecycle against a disposable copy upgraded from the previously verified 0A.2 schema. Separate restricted applicant sessions from operational sessions. Apply the existing password KDF and store email verification and scoped-session credentials as digests. Use the existing session validation boundary for deactivation and disconnect active customer sockets after committed revocation. Keep legacy request activation via the email invitation after approval. Verify migration, registration gates, lifecycle, Admin and applicant UI, and affected browser/onboarding/HTTPS/isolation suites before presenting the updated manual stage. The full responsibility transfer and historical assignment model stay in Phase 2.

0A.2 final refinement separates reliable authorship-based responsibility from unassigned company work. Phase 2 will add explicit tender and auction assignments, preserve original creators, track current responsibility, and support transfer only to eligible active employees in the same company. Assignment history records the Admin actor, reason and time. Route individual notifications to the responsible employee. Support normal transfer before departure and post-emergency reassignment, with future billing-contact replacement and authorization integration. Validate the targeted 0A.2 correction before manual acceptance.

0A.2 is verified and owner-approved. After the owner confirms its Git commit, begin 0A.3 tender approval and scheduling. Keep submission approval, Admin operational review, approved future schedule and conversion separate. Preserve authorized post-conversion operations and historical records. Financial authorization remains a future independent gate. 0A.4 and billing remain separately gated.


The final 0A.3 correction gates Admin amendment approval on a current comparison and confirmation. Use an additive SQLite upgrade for historical evidence and a bounded history query. Preserve existing authorized emergency operations, procurement approvals and notification recipient rules. Run the focused production-build amendment and tender checks, then back up the synthetic manual fixture before owner testing. Minimum scheduling notice, 0A.4 presentation work, Phase 2 individual targeting and billing remain outside this checkpoint.


### 0A.3 close and Phase 9 editing follow-up

Use the 0A.3 owner-approved build `phase0a3-amendments-7uQdab` as the baseline. Begin authorized 0A.4 numerical input, IST and countdown work after owner confirmation of the 0A.3 commit. Billing remains independently gated.

Phase 9 includes a dedicated Admin Edit Auction page or structured editing interface. Prefer a dedicated page for complex multi-lot auctions and choose the layout during that phase. Show auction identity and status, prepopulate existing values, group specifications, schedule, commercial terms and supplier information, enforce existing state-based field restrictions, and provide clear save/cancel and consequential confirmations. Reuse Builder components and authorized backend operations. Phase 10 includes integrated browser and authorization verification for this editing journey.


Checkpoint 0A.4 began from owner commit `7e8f846`. Use the isolated focused acceptance runner first, then provide the verified stage for owner manual testing via the existing launcher. Record the evidence and await explicit acceptance and the owner-run checkpoint commit before beginning billing.


### Phase 1 entry gate

All preliminary checkpoints are owner-approved. Use owner-accepted `phase0a4-schedule-Cd9NZk` as the baseline for verifying the additive billing foundation migration on disposable pre-billing fixtures. Start after owner confirmation of the 0A.4 commit. Use existing procurement behavior during Phase 1 and keep operational billing enforcement, customer billing screens and later financial workflows in their approved phases.


### Phase 1 storage and recovery

The startup transaction records `billing-foundation-v1` after applying all additive DDL. SQLite foreign keys and recursive triggers are enabled on initialized connections. Organization IDs scope obligation, quote and ledger joins. Optional pending procurement anchors let future direct-auction work build a non-operational draft before an auction exists. The unique tender and auction anchors reserve one billing lineage each, and a populated anchor cannot be changed. Draft revisions are immutable rows. Acceptances reference exact revisions, and verified ledger structures reference an accepted version. This preserves a separate state boundary for later financial authorization. Place the future workflow checks, bank evidence, refund eligibility, credit reservations and pass issuance in their approved phases. No launch gate or workflow is active in Phase 1.

Monetary input reaches the foundation as integer paise. Convert supported rupee text with integer arithmetic. Case-insensitive unique references distinguish inbound from outbound financial records. Typed records distinguish cash, withholding and reversals. A reversal references and matches an existing same-quote receipt or withholding entry, and cannot be applied twice. Draft mutations append a version and its audit row in the same write transaction. Operation replay compares the original business payload digest, not mutable record attributes. Keep session credentials and tokens out of the audit.

The first upgrade test uses a disposable fixture created by the accepted 0A.4 backend. Phase 1 DDL and migration marker roll back together if startup fails. For manual QA, stop the fixture server and use the existing launcher after the automated gate. The launcher creates a consistent native SQLite backup before opening the fixture with the new build. If recovery is needed, preserve the upgraded snapshot, restore a separate copy of the pre-upgrade backup and open that copy with the matching accepted 0A.4 build. Validate integrity and record counts before switching any fixture. No down migration drops financial records. Bring any future rollback after commercial writes to explicit reconciliation.


### Financial document roadmap after Phase 1

| Phase | Approved deliverable |
| --- | --- |
| 1 | Preserve the accepted obligation, version, acceptance and ledger foundation. Confirm additive compatibility with the quotation supplement. |
| 3 | Admin issuer and separate company billing profiles, controlled legal/tax effective configuration and review, protected versioned receiving bank settings. |
| 5 | Original NexTrade quotations, issue/expiry and acceptance lifecycle, immutable issuer/customer and financial snapshots, and bank-free draft or awaiting-acceptance document generation and retrieval. |
| 6 | Authorized instructions linked to the exact accepted quotation and approved bank version, secure finance links, payment gates, rotation and historical instructions, manual reconciliation and receipt evidence. |
| 9 | Final original financial document design, dashboards and dedicated Admin Edit Auction interface. |
| 10 | Integrated checks for accurate issued and historical documents, payment eligibility, bank changes, tax transitions and preserved authorization. |

Use separate additive snapshot tables referenced to the exact organization-scoped quotation revision. Use the exact acceptance key for accepted payment instruction history. Keep bank account data out of issuances awaiting acceptance. Profile revisions and immutable logo assets can be linked or copied into the snapshot; artifact generation and regeneration read the frozen document data, while current payment eligibility is determined separately. No Phase 1 schema changes were needed for these extension points.


### Phase 2 responsibility and recipient boundaries

Company owns the record throughout reassignment. Original authorship is stored independently, and assignment uses a separate version and append-only history. Existing unassigned records keep their authorized company management path. Admin assignment and transfer use current, active same-company staff. A whole-work transfer compares the confirmed versioned workload in the same transaction. Emergency revocation leaves unresolved work discoverable. This phase does not confer billing rights.

Capture the intended audience along with the scoped notice and durable email jobs. Company notices use existing organization authorization. An explicit recipient list narrows both channels and can carry selected billing contacts when their later workflows supply the list. For an operational event on unassigned work, use no implicit company delivery. Assigned tender revisions/decisions, amendments and auction operations capture recipients at commit. Keep procurement status refreshes and authorized vendor invitations on their existing separate paths. Email retries protect the logical job. External mail submission cannot be made atomic with SQLite acknowledgement after a process interruption.

Manual QA uses the native backup from the existing launcher before starting the accepted Phase 2 stage. For rollback, preserve the upgraded fixture, copy the pre-upgrade backup and open that copy with the accepted Phase 1 build.

### Phase 2 final corrections and Phase 9 search standard

Use the shared search controls in the Builder, company picker and employee directory and responsibility workflows. Searchable options expose display text and explicit selection IDs. Selected company changes clear and reload dependent records. Explicit master-directory supplier selection continues, with any company-pool link applied as part of saving the auction. Server admission for explicit supplier IDs accepts the selected company's pool, an existing active invitation on edit or an approved directory supplier.

Direct and tender conversion insert within immediate SQLite transactions and use the same reference allocator. An additive table backfills existing IDs and records subsequent inserts. The allocator checks previous case variants and retired references in the shared company-code namespace. The existing primary key enforces uniqueness. The rollback procedure uses a copy of the backed-up manual fixture and the previously verified stage. Future billing work reuses shared search from the first screen. Phase 9 handles remaining legacy search standardization and the separately deferred dedicated edit page.

Phase 2 passed owner verification on `phase2-responsibility-BRaJ8C`. Use that stage as the Phase 3 additive migration baseline. Begin Phase 3 after the owner confirms the Phase 2 checkpoint commit. Preserve the approved quotation layout in a standalone specification at Phase 3 entry and include it in the Phase 5 acceptance gate.

### Phase 3 settings and security
The Admin Billing Settings workspace reuses shared company and employee selection, text and numeric controls, the established native dialog and bounded history. The additive billing-settings-v1 migration extends policy defaults and adds immutable setting revisions, content-addressed logo assets, per-Admin PIN state, current contact membership and audit history. Profile changes preserve procurement and employee data. Version IDs are stable inputs for later snapshots.

Bank and verified contact changes require per-action PIN confirmation with a one-use operation ID and expected revision. The same immediate transaction covers authorization, mutation and audit. Failures and lockout persist across sessions and restarts. Password recovery preserves any active lockout. Phase 5 implements the complete [approved A4 quotation design and acceptance gate](QUOTATION_DESIGN_SPEC.md). Phase 6 implements unpaid finance-link rotation, affected-customer notification and historical payment instructions using the bank versions. Refund completion and payment reversal reuse the per-action helper in their later phases. Phase 3 leaves existing procurement and tax charging behavior in place.

### Phase 3 manual corrections
The Admin business route authorizes before parsing the larger upload and bounds concurrent processing. Sharp decodes allowed raster formats and re-encodes an aspect-preserving PNG at up to 1024 pixels on its longest edge, reducing further when required to stay within the existing 256 KB immutable asset limit. No database migration is required. Public branding returns only the current asset URL. The asset endpoint checks current configuration and revalidates cached requests. Historical asset retrieval stays Admin-scoped and Phase 5 snapshots follow [QUOTATION_DESIGN_SPEC.md](QUOTATION_DESIGN_SPEC.md).

Suggest confirmed organization fields for a blank billing profile. Guard draft company switching, preserve saved profile precedence and support explicit copying without writing until save. Audit history uses filtered SQL queries, IST calendar boundaries, bounded pages and allowlisted field comparisons derived from existing revisions. The financial authorization infrastructure and schema remain in force. Phase 9 deferrals remain unchanged.

The accepted Phase 3 migration baseline is `phase3-corrections-VHolac`. Start Phase 4 from the committed checkpoint after the owner confirms the commit. Reuse the working pinned dependencies. Phase 10 requires independent clean installations from the committed lockfile on Windows x64 and the intended production runtime and OS. Verify the native SQLite and Sharp binaries by exercising both modules, then start and smoke-test the extracted release independently of local QA junctions. Record the verified installation and recovery steps.
## Phase 4 implementation boundaries

| State | Available transitions |
|---|---|
| Initial agreement required | Admin with effective company contacts proposes a positive fee. An opposite party may accept, reject or counter the pending offer. A customer who accepts or counters explicitly assents to the applicable terms. |
| Protected | The agreed fee is effective. The revision window opens at 30 elapsed days. |
| Revision window | Admin may propose a revision and explain any increase. A pending offer is actionable through its full response window. A window with no proposal renews the current agreement and records a new protection cycle. |
| Awaiting response after the revision window | The active offer remains actionable through its deadline. A counteroffer has its own response deadline. |
| Resolution required | After a failed revision with no pending offer, Admin may renew the same fee or suspend future cash and credit commitments with a reason. |
| Suspended | Existing procurement and rights remain available. Explicit renewal of the same fee starts a fresh protection period. Later phases consult the independent cash and credit eligibility state. |

The Additive SQLite migration introduces fee offers, immutable terms, protection cycles and commercial activity keyed by organization. Actual mutual acceptances use the existing immutable fee agreement table. The current offer and history version are checked inside a write transaction. Receipt of a retried operation returns the original result. Staging uses an isolated Phase 3 snapshot for upgrade and restart verification. If an owner-approved manual upgrade must be reverted, stop the local QA process and use its pre-start backup for the prior checkpoint. Keep any newer database as separate evidence.

Admin Billing → Fee Agreements provides a paginated company search and negotiation queue. Buyer Billing stays available before initial agreement. Both portals offer bounded version history and per-operation confirmation. Proposals and response reminders go to effective billing contacts or Admin according to the party required to act. Agreed fees, renewal and commercial status announcements reach company members. Approval requests use the per-user feed, private socket room and queued mail.

The commercial interface correction adds a compact server-derived queue, a direct link to the existing protected company contact form, and an accessible terms reader. The notification bell's existing connection signals relevant commercial refreshes. A visible-tab check every 60 seconds and focus revalidation cover missed events and ordinary employees who do not receive private approval notifications. Reuse `ContextHelp` in the designated later UI scope for ceiling price, reserve price, anti-sniping, hard stop buffer, pay-later, UTR, TDS and Auction Passes. The correction has no AI component.

## Revised checkpoint sequence

| Phase | Deliverable |
|---|---|
| 0 | Preliminary corrections |
| 1 | Billing foundation |
| 2 | Employee responsibility and notifications |
| 3 | Billing settings and security |
| 4 | Company fee negotiation and commercial agreements |
| 4A | Dedicated vendor functional and security verification |
| 5 | Quotations and original A4 PDF |
| 6 | Manual payments and finance links |
| 7 | Pay-later and financial auction integration |
| 8 | Cancellation, refunds and Auction Passes |
| 9A | Admin and customer dashboards |
| 9B | Vendor portal improvements |
| 9C | Shared UI and document refinement, including the deferred dedicated Admin Edit Auction interface |
| 10 | Integrated verification, deployment and release |

Phase 4A begins after the owner confirms the Phase 4 commit. Inventory existing vendor functionality and verify onboarding and KYC, dashboard and specifications, authorized invitations and sessions, bid validation and auction lifecycle, socket and report isolation, notifications, independent browser sessions and bounded concurrent auction operation. Use disposable fixtures for verification. Record observed latency, errors and resource usage where measurable. Hosting-laptop capacity verification remains in Phase 10. Fix confirmed security or essential functional defects within Phase 4A and defer presentation improvements to Phase 9B.

Phase 9B covers vendor navigation, dashboard organization, schedules, live bidding feedback and reconnection, lot details, authorized personal bid history, specifications, notifications, KYC, reports, responsive layouts and contextual help. New features require scope approval. Vendor scoring, analytics and AI are excluded.

Run relevant vendor regressions after changes to auction eligibility, scheduling, launch, bidding, reports or cancellation. Phase 5 covers quote privacy, Phase 6 covers payment and bank privacy, Phase 7 covers financial launch gating and authorized auction state, and Phase 8 covers cancellation and financial privacy. Phase 9B covers its changed vendor interfaces. Phase 10 runs the integrated vendor functional, security and concurrency checks. The quotation design and native SQLite and Sharp installation requirements continue to apply.

Phase 4 is owner-accepted on `phase4-corrections-mKHzGx/retry-Rramqm`. Gate Phase 4A work on confirmation of the Phase 4 commit. In addition to disposable automated fixtures, Phase 4A must deliver owner-run additive persistent fixtures on the existing synthetic manual QA database. Back up before modification, preserve existing data, keep test credentials in the ignored local credentials file and refresh scheduled or live scenarios by adding fresh auctions while retaining historical ones.

Phase 4A is owner-approved for progression on `phase4a-corrections-2mBQuN/retry-u96DSi`. After confirmation of the Phase 4A commit, begin Phase 5 by investigating the reported explicit-logout and fresh-login bidding-seat state. Preserve the existing exclusive seat model and original logout, disconnect and relinquishment rules. Include the focused regression and final manual check within Phase 5. The next deliverable is the approved original A4 quotation in [QUOTATION_DESIGN_SPEC.md](QUOTATION_DESIGN_SPEC.md).

Phase 9B must deliver vendor account settings, change PIN with the current credential, verified-email forgotten-PIN recovery and appropriate Admin-assisted recovery. Reset links must expire and be single-use. Invalidate sessions after reset, notify the vendor of credential changes, and enforce rate limits and failed-attempt controls. Keep vendor and Admin financial PINs separate. Preserve the vendor presentation scope, native dependency release checks and the actual hosting-laptop capacity test.

The Phase 9B owner checkpoint uses `tests\run-phase9b.cmd` on a source-fingerprinted stage. The passing gate supplies the requirement evidence, screenshots and isolated review snapshot. Review can use the snapshot or a disposable copy of the usual manual database on port 3017. Obtain owner visual approval before the Phase 9B Git checkpoint.

### Phase 5 correction and dependent phase gates

| Phase | Gate |
|---|---|
| 5 | Automatic company-scoped quotation association and issue rules, standalone token quotations, acceptance and history, direct Billing navigation and procurement links, and visual approval of the Tele Services-inspired PDF. Reopen no previous financial decisions. |
| 6 | Manual UTR and bank-credit verification, TDS and adjustments, secure finance links, and eligible advance token issuance. Use the immutable quote unit price and quantity to determine the amount to settle and preserve per-token attributable payment. |
| 7 | Customer-initiated pay-later request and Admin decision, terms/capacity/overdue/grace enforcement, and authorization before auction launch. Integrate pay now and eligible token or pass reservation without price-difference charges. |
| 8 | Cancellation, restoration, eligible pass issuance, and mutually exclusive redemption and refunds. Base refunds on original attributable eligible payment and prior adjustments. |
| 9 | Integrated Billing dashboard, expanded documents and usability, plus the deferred vendor improvements and secure PIN change and recovery. |

Phase 5 uses additive SQLite tables for immutable standalone quantity and keyed procurement replays. The established fee version foreign key stays tied to the unit price. The standalone settlement total is unit price multiplied by quantity, bounded to safe integer paise. Current acceptance stores the existing immutable quote revision. Existing procurement, logo, issuer, terms and bank snapshots survive the migration. Back up the persistent synthetic QA database using the existing launcher after automated gates pass.

Final Phase 5 polish covers the default and historical quote logo, clear buyer billing details, one Admin Billing entry, notification positioning and aligned Billing filters. Phase 6 includes the available-token count only after eligible verified issuance. Phase 9A completes the Admin/customer Billing dashboards, Phase 9B covers vendor UX and secure PIN change and recovery, and Phase 9C covers the remaining shared UI and financial document consistency. The Phase 10 Windows clean-install and hosting-laptop capacity gates remain unchanged.

Phase 5 is owner-approved for progression from `phase5-corrections-q7xyoI` with the draft cancellation and logo observations carried forward. Begin Phase 6 after the owner confirms the Phase 5 commit. Review the approved payment and entitlement foundations, then deliver manual verification and reconciliation, scoped finance links, actual token issuance and visibility, and shared branded acknowledgment and receipt documents. Keep due dates, overdue/credit restrictions, redemption and auction launch authorization in Phase 7. Keep paid cancellation, restoration, refunds and outward bank transfers in Phase 8.

### Permanent UI architecture

Use dedicated pages for large directories, entity-specific workspaces, detailed histories and complex workflows. Use tabs for closely related sections and modals for small actions. Minimize unnecessary interactions rather than minimizing the number of pages.

Apply this to later phases through stable URLs, meaningful breadcrumbs, bounded server-side collections and restoration of directory search and filters. Phase 6 uses company Payments and Tokens pages and a separate global pending verification queue. Phase 8 refunds must use the original receipt-attributed cash and withholding separately. Unallocated bank credits and excess cash remain distinct from verification allocations. Human-friendly future payment document numbers remain Phase 9C work and must not replace existing immutable receipt references.

Phase 6 is owner-approved for closure on `phase6-corrections-lfBtEm`. Its company payment directory has passing automated coverage and remains individually pending in the owner's manual checklist. The next implementation gate is owner confirmation of the Phase 6 commit. Phase 7 preserves the established manual payment and entitlement records while adding gated financial authorization in its approved scope. Keep Phase 8 cancellation, restoration and refunds, Phase 9 interface and document work, and Phase 10 release verification in their respective phases.

Phase 7 builds from `dfca841`. It applies one additive SQLite migration. The existing manual QA launcher verifies both compiled fingerprints and captures a database backup before migration. For a QA rollback, stop the isolated server and retain both the migrated database and its backup before selecting the earlier Stage 6 build. Use that saved pre-migration copy if rollback is required. Complete automated and manual Phase 7 acceptance before checkpointing or starting Phase 8.

The owner’s 14 December 2026 decision supersedes the earlier lengthy manual checklists. In Phases 7–10, prepare functional automation alongside changes, generate a per-requirement report with actual evidence, and use an isolated populated preview with actual screenshots. The owner reviews visual quality, navigation and usability. Use one owner-run verification command and an unchanged-build retry after test-only fixes. Keep Phase 10’s native Windows clean installation, extracted runtime and realistic testing on the actual i3 hosting laptop.

Phase 7 is owner-approved on `phase7-corrections-QzE1mt`. Gate Phase 8 application edits on successful confirmation of the owner’s Phase 7 commit. Once authorized, Phase 8 keeps its cancellation, refund, Auction Pass and restoration scope and includes a bounded check for equivalent credential-input exposure in existing authentication and protected confirmation forms. Maintain the automated-first process and provide both populated synthetic and manual-copy review modes on port 3017, preserving the original manual database.

In Phase 9A, place Settings beside Billing in the Admin shell and move both areas to contextual sidebars. Settings uses a browser-style vertical navigation with the existing six configuration sections. Billing uses a sidebar for Overview, Fee Agreements, Service Quotations, Token Purchase Quotations, Payments, Pay-later, Tokens and Refunds. Preserve direct links and authorization. Phase 9C completes shared layout consistency. Phase 8 refund routes and components should fit that architecture without adding another full-width navigation tier.

Phase 8 operates from the owner-confirmed Phase 7 checkpoint `a5f7dfe`. Run the isolated Phase 8 gate before visual review. The startup migration adds cancellation and immutable refund records and copies existing reservations into the entitlement history. The `manual-copy` QA review opens the established manual SQLite source read-only and migrates the newly backed-up copy on startup. To return to the previous behavior, stop the copy and restart the verified earlier build with its original pre-Phase-8 data. Do not use the previous build as a migration rollback on a written Phase 8 database.

Phase 8 is owner-accepted on `phase8-refunds-1VcPeT/retry-XyAJfj` with 16 automated gates and all seven visual checks passed. Start Phase 9A after confirmation of the owner-run Phase 8 commit. Use dedicated pages for substantial records and stable company links, related tabs for nearby views, and dialogs for short actions. Reuse the approved billing services for server-side integer-paise summaries and company-scoped action links. Preserve the existing settings forms, route compatibility and role boundaries. Phase 9A includes an isolated verification runner and synthetic or manual-copy review on port 3017. Phase 9B, Phase 9C and Phase 10 retain their documented scopes.

### Phase 9C carried-forward observations

The owner accepted Phase 9A with these remaining items. Address them in the coordinated Phase 9C pass. Preserve the independent Settings workspace, contextual Billing navigation, sticky sidebars, global palette and printable documents. Phase 9B is limited to the approved vendor experience and credential work and starts after the confirmed Phase 9A commit.

| Area | Phase 9C requirement |
|---|---|
| Company financial directory | Align table columns and monetary values, search and filters, field heights, company identity, commercial status and actions. Preserve exact immutable company IDs and existing directory information. |
| Accounting export | Inspect the raw CSV date values for the reported Excel `#####` display before classifying the symptom. The accepted synthetic browser download asserts valid `YYYY-MM-DD` IST dates in the selected range. The owner's export has not been inspected. CSV carries no column widths or cell formatting. Retain CSV and evaluate a lightweight optional XLSX export with typed dates, suitable widths, currency formatting, styled headers and the same filters, ledger records and authorization. |
| Refunds directory | Use the shared financial table in place of oversized company rows. Retain the cross-company review queue and company details, with requested, approved, processing, completed, rejected and applicable withdrawn states. |
| Token history | Present structured purchases with the original quotation and price, funding record and settlement receipt. Preserve individual reservation, consumption, restoration, refund lock and completed refund history. Use a dedicated paginated collection for large purchases. |
| Pay-later | Align eligibility, available arrangements, compact company policy, request history, actions, empty states and status presentation. Retain approved restrictions and exceptions. |
| Semantic styling | Use blue for information and active states, green for verified, completed and available, amber for pending or attention, red for critical restrictions, overdue or rejection, and slate for inactive or unavailable. Pair color with readable labels and sufficient contrast. Apply shared table, control, link and filter standards across relevant Admin and buyer operations. |

Retain the existing Phase 9C work for shared search, financial document numbering and consistency, branding, a dedicated Admin Edit Auction interface and responsive refinements. Phase 10 retains integrated tests, independent processes, clean Windows installation, extracted startup, hosting-laptop capacity, live email and legal and accounting review.

The Phase 9B gate passed on `phase9b-vendor-FMKrxk/retry-jd6rDY`. The owner authorized closure and identified three priority Phase 9C pages. Redesign the **customer** Auction Tokens purchase history and its paginated individual record access, `/admin/billing/companies`, and the company financial overview. Carry forward the cross-workspace presentation and operational consistency work, dedicated Admin Edit Auction, immutable financial document references and print consistency, and the accounting CSV and XLSX evaluation. Verify the reported pages at ordinary viewport widths and representative effective zoom sizes. Use the explicit persistent QA mode for owner changes and disposable databases for tests. The Phase 9C implementation starts after the confirmed Phase 9B commit.

The owner accepted Phase 9C on `phase9c-consistency-G1nHo7/retry-ezXdlj`. In Phase 10, coordinate the Agreed Auction Fee and Pay-later sections and reduce gaps around Cash Reconciliation and Auction Entitlements on `/admin/billing/companies/:companyId`. Preserve responsive navigation, financial values and authorized destinations. Begin Phase 10 with the bounded reconciliation in the owner handoff after the Phase 9C commit is confirmed.
