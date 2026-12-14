# Billing acceptance matrix · draft

| Family | Requirements | Evidence required |
| --- | --- | --- |
| A00 | R00–R22 | Current source and lock identity, recovered suites, role/transition/recipient maps, owner decisions. Pending. |
| A01 | R19 | Fresh and upgraded disposable DB, rerun, FK/unique checks, transaction rollback, backup and restore. |
| A02 | R02 | Admin provisioning, owner and teammate activation, forbidden fee mass assignment, restricted direct route, successful agreement. |
| A03 | R03, R19 | Two companies with several employees, matching and unrelated assignees, role and tenant isolation, reassignment and removal, reports and sockets. |
| A04 | R04 | Positive paise boundary, acceptance by opposite party, stale/version and concurrent contact responses, preserved history. |
| A05 | R05 | Deterministic boundary clock and restart, renewal/no renewal, latest valid response and preserved existing rights. |
| A06 | R06 | Both creation paths with one obligation, versions, stale/PDF markers, independent specs and quote acceptance, retry. |
| A07 | R06, R09, R19 | Draft creation plus edit, reschedule, invite, timers, socket and reconnect remain closed until authorized. Positive funded launch. |
| A08 | R07 | Reference parsing, duplicate/foreign claims, manual verification and rejection/resubmission, concurrency with native ledger rows. |
| A09 | R08 | Exact/TDS/partial/excess/multi-transfer, late old instruction, correction reason, receipt/due and live preservation. |
| A10 | R07, R15 | PIN-protected versioned account changes, prior link revoked, paid history preserved, private mail. |
| A11 | R13 | Only scoped views and claim submission, expiry/rotation, generic denials, pending claim, no sensitive logs or cache. |
| A12 | R09 | Last credit slot race, snapshot deadlines/settings, release and report eligibility. |
| A13 | R05, R08–R09 | Multiple restrictions, missed held start, grace deadline, restore and privacy of vendor notices. |
| A14 | R10 | Exact cutoff and cancel/start race, vendor revoke and retry, platform relief, pending verification. |
| A15 | R11 | One pass per settled lineage, fee change, concurrent reserve/refund, restored identity and permanent consumption. |
| A16 | R11–R12 | Staged refund workflow, separate transfer record, PIN, duplicate reference, uncertain result and withdrawal. |
| A17 | R15 | Per-action PIN, setup/reset, 5/15 lockout persistence, race, retry, redaction and UI. |
| A18 | R14 | Intended-only email/API/socket/count/read/dismiss, unrelated and removed users, retry and restart. |
| A19 | R17 | Six PDFs, versioned snapshots and authorized downloads, writable-on-retry storage and safe CSV export. |
| A20 | R18 | Explicit terms check, version retention/acceptance, accessible legal pages, current behavior and legal approval. |
| A21 | R16 | Owner and real browser journeys, company/employee dependencies, errors, focus, mobile and financial confirmation. |
| A22 | R00, R20, R22 | Recovered procurement tests, fresh compile/build, audit, clean Windows install and extracted production smoke, hashes and logs. |

All new families are pending. Historical baseline is the verified ZIP and candidate execution.json. Owner current-root baseline at commit `3470ebf9102d46bcf2a2eef104c5fa9eb6dce520` passed both typechecks, both builds, 121 Vitest tests and 17 of 18 MJS suites on retry. Browser failed after checkpoint 9 on reading a reloaded editor field. The isolated test has been synchronized with actual form hydration and strengthened with SQLite assertions. Focused browser retry and manual UI remain pending. Retry log SHA-256 `8deafe0075453749a6caef9c1b84538a0e0d5721986a2f618f3c15ed0fd22c6d`.

Focused owner-run verification used a fresh client build and `node tests\browser-acceptance.mjs`. Exit 0 and all 20 checkpoints passed. The application source and lockfile matched the suite retry. The staged test synchronization was the only test change. Evidence is in `NexTrade-QA/billing-phase0-baseline/browser-focused.log`. Automated procurement baseline is verified across the two runs. Manual UI acceptance and all billing implementation tests remain pending.

## Phase 0A extension

P0-01 through P0-09 are tracked individually in PHASE_0A_CORRECTIONS.md, with focused automated and manual acceptance. P0-01 isolation remains pending investigation. P0-07 incident remains unverified. Manual observations are evidence of reported behavior, not proof of root cause. The previously verified owner-run automated baseline is unchanged.

0A.1 new evidence pending. Run `tests\run-phase0a1.cmd` for fresh typechecks, build, the new HTTP/SQLite/Socket.IO/Chromium suite and shared rejoin, event scope, report access, HTTPS and browser suites. Manual smoke requires duplicate-name companies, separate browser profiles, account switch and background tab, both bells, and signed-out versus signed-in observer access. Record exact commit, source diff, stage logs, pass counts and manual notes before checkpoint approval.

| Follow-up | Status and evidence |
| --- | --- |
| 0A.1 automated isolation | Passed on owner-run test stage `phase0a1-6675-14443`. Both typechecks, build and all six suites exited 0. Isolation log lists each assertion group and correlates fixture ownership and recipients. |
| 0A.1 manual isolation | Passed for duplicate Student companies, notification and dashboard separation, owner/Admin observer access, no-key denial, account switch and cross-tab logout. Original disclosure did not recur. No claim about its original cause. |
| OBS-01 existing automated authorization | Passed. The isolation suite asserted signed-out and foreign buyer results for the same valid link on the observer page, room state and procurement PDF, owner and signed-out joins, foreign denial, dropped old memberships, stale reconnect, revoked room eviction, and expired/revoked page and socket denial. The browser steps checked valid signed-out and foreign buyer results. |
| OBS-01 sharing UI | Automated issuance, clipboard copy, signed-out viewing and foreign buyer denial passed. Owner manual acceptance passed 5/5, including opening the same valid link signed out and as a foreign buyer. |
| UI-01 individual unread state | Automated opening, individual read, repeat click, refresh, mark-all and isolation passed. Owner manual acceptance passed 7/7. |
| UI-02 countdown | 0A.4 pending. Verify explicit start/end labels, IST, distinct styling, terminal and held states. Existing scheduled timer counts from stored start minus server time. |

Follow-up evidence is `NexTrade-QA/phase0a1-ui-4862-12854/ui-followup.log` and the owner-reported `UI_FOLLOWUP_PASSED`. Persistent environment setup, startup and logins passed 4/4. Restart without setup preserved accounts, auction and read state, 4/4. Final manual total was 20/20 with no pending checks. Checkpoint 0A.1 is verified and owner-approved. 0A.2 work awaits confirmation of the owner-run commit.

### 0A.2 focused acceptance · automated checks passed, manual pending

| Check | Evidence required |
| --- | --- |
| P0-02 / A01 | Upgrade a disposable 0A.1 database, retain existing user/company rows, restart, check SQLite integrity and foreign keys. Manual launcher backs up the persistent fixture before migration. |
| P0-02 / A02 | New organization and separate same-name organization, matching warning, explicit company selection for employees, valid activation, duplicate/invalid identity and privilege-field rejection. |
| P0-02 / A02 | Public intake has generic responses, no directory and no access. Admin-only suggestion queue, existing/new/reject outcomes, private selection, checked verification, activation and repeat/concurrent decisions. |
| P0-09 / A03 | Managed employee reads its company, edits its own tender, cannot mutate an unrelated tender or company directory, and cannot see foreign record or notices. Preserve 0A.1 observer and session policy. |
| A21–A22 | Real Chromium registration, private review, deliberate same-name selection and activation. Affected existing UI, HTTPS, onboarding and isolation suites. Owner manual walkthrough uses persistent data. |

Owner evidence at `NexTrade-QA/phase0a2-19468-31425` records `backend-types`, `frontend-types` and `build` at exit 0. The original `phase0a2-registration.log` retains the Chromium `Action` select timeout and earlier pass checkpoints. The corrected source explicitly labels the action and shared company selects. The owner-run retry exited successfully (`REGISTRATION_RETRY_PASSED`). `registration-retry-build.log` verifies the existing backend fingerprint and the newly rebuilt frontend fingerprint. `registration-retry.log` confirms A01 migration/restart, A02 company and employee activation plus private intake and concurrent decisions, A03 managed-employee boundaries, and A21 the completed registration and membership browser journey.

The corrected frontend typecheck passed at 21:02:34 IST on 8 December 2026, as shown by the empty `frontend-types-corrected.log` and the conditional chain reaching the next step. The original `phase0a1-isolation.log` preserves the CMD parsing error before assertions ran.

The owner-run batch retry returned `PHASE_0A2_REMAINING_PASSED` on the corrected stage. Each suite exited 0. `phase0a1-isolation-retry.log` records 4 isolation checkpoints, `onboarding-regression-retry.log` records 33 checks, `https-regression-retry.log` records 4 checks, and `browser-acceptance-retry.log` records 20 checkpoints. All mandatory 0A.2 automated checks have passed. Owner manual acceptance remains pending.

### 0A.2 owner manual corrections · pending verification

The original automated evidence is historical for this revision. Owner acceptance was withheld. Eighteen of 22 considered checks were possible, with no verified manual pass count.

| Check | Revised acceptance evidence |
| --- | --- |
| A01 migration | Open a disposable original 0A.2 database, retain account and passwordless pending registration, reopen and verify integrity and foreign keys. Complete legacy approval through a valid email invitation. |
| A02 signup and access gates | Verify password/confirmation validation, protected credential storage, duplicate safety, persisted queue entry, private company suggestions, resend and throttling, expiry, replay, wrong applicant, either independent gate, original-password login, rejected status and approved access. |
| A03 employee lifecycle | Verify Admin-only company-scoped list, counts, distinct organizations, activation rotation, protected HTTP/socket/report/notification restrictions, audit, safe normal/emergency deactivation, reactivation without stale sessions and preservation of active work and authorship. |
| A21 UI and A22 regressions | Real browser signup, approval and email verification via offline capture. Search and keyboard company selection, no preselection, direct employee creation and lifecycle, and narrow-viewport checks. Existing HTTPS, onboarding, browser and isolation suites. Owner manual validation of loading, errors, search, keyboard interaction and preserved synthetic records. |

Execute `tests/run-phase0a2-manual-corrections.cmd` and attach named statuses and evidence directory. No revised assertions are recorded as passed yet.

Owner evidence `NexTrade-QA/phase0a2-manual-corrections-9s5toh` records staging and backend typecheck at exit 0. The first frontend run exited 1 on two TS2550 errors from `String.replaceAll` in ES2020. The display formatting now uses a global regex replacement. The resumed frontend check, builds and all revised test assertions are pending.

Owner resume `retry-LK0Yjj` passed the corrected frontend typecheck, both production builds and both fingerprints. The registration test failed to parse before assertions ran due to a duplicate `cookie` binding in the HTTP helper. The response binding was renamed. Reuse the successful typechecks and builds, rerun registration and then the four regression suites. Manual acceptance remains pending.

### 0A.2 final manual refinements · pending verification

The prior corrected build passed all automated checks. The owner-run `retry-cXWxK9` logs show 6 registration checkpoints, 4 isolation checkpoints, 33 onboarding checks, 4 HTTPS checks, and 20 browser checkpoints. The owner subsequently reported normal deactivation incorrectly blocked and requested compact employee presentation and a non-shifting company selector. These manual checks remain open.

| Check | Required evidence on the refinement |
| --- | --- |
| A03 responsibility and access | Unassigned work appears once at company level. No-work employee and employees with concluded or other employees' work remain eligible. Individual work and the last eligible company buyer are protected. Emergency and normal revocation, audit, reactivation, cross-company denial and historical integrity remain covered. |
| A21 desktop and narrow viewport | Employee counts, contact info, dates, account status, search, filters and eligible actions. Company overlay is anchored and within viewport, leaves form geometry stable, dismisses on outside click and Escape, and supports keyboard selection without preselection. |
| A22 affected regressions | Owner-run frontend/backend typechecks, production builds and fingerprints, registration/lifecycle Chromium and API coverage, isolation and shared browser acceptance. Preserve verified onboarding and HTTPS evidence for unaffected paths. Manual acceptance is separate. |

Owner stage `phase0a2-manual-corrections-5eGt8t` passed staging, both typechecks, both builds and both fingerprints. Registration reached five pass checkpoints and then failed a Chromium geometry assertion because it measured the inner listbox instead of the popup box. The corrected assertion measures the aligned outer popup without a tolerance. Registration completion, isolation, browser acceptance and owner manual acceptance remain pending.

### 0A.2 final UI polish · verified and owner-approved

Owner follow-up stage `phase0a2-manual-corrections-8f7aS4` passed both typechecks, both builds, both fingerprints and the registration, isolation and browser suites. Owner reported that emergency deactivation preserved the scheduled synthetic auction. This evidence predates the final UI polish.

| Check | Required focused evidence |
| --- | --- |
| Account activity retrieval | Admin and matching company scope, recent limit of three, total count, 10-entry pages, stable newest-first order, actor resolution and fallback, historical rows preserved. |
| Employee directory and account details | Six columns align before and after expansion, mobile has no horizontal overflow, action state and activation/deactivation/reactivation continue to work. |
| Bounded UI | Latest three activity entries, full-history modal with pagination and internal scrolling, collapsed individual and unassigned work with counts, complete lists reachable by scrolling, company warning stays visible. |
| Shared selector | Same-name choices, keyboard selection and dismissal, unchanged form geometry. |

Final owner-run evidence is `NexTrade-QA/phase0a2-manual-corrections-MTbJhC`. Archive, extraction, both typechecks, both builds, both fingerprints and `phase0a2-ui-polish` exited 0. `PHASE_0A2_UI_POLISH_AUTOMATED_PASSED` confirms completion. The focused suite logged three passing checkpoints.

| Final owner manual check | Result |
| --- | --- |
| Employee table alignment | Pass |
| Manage Account layout | Pass |
| Account activity presentation | Pass |
| Bounded activity history | Pass |
| View Full History | Pass |
| Individual procurement work | Pass |
| Unassigned company work | Pass |
| Overall UI acceptance | Pass |

Final manual total is 8/8 passed, 0 failed, 0 blocked and 0 pending. Owner recorded no observations and committed the accepted checkpoint as `3756df0`. Preserve all prior evidence.

### 0A.3 · owner execution pending

Entry gate completed with owner commit `3756df0`. Prior 0A.2 evidence is retained.

| Check | Required evidence |
| --- | --- |
| Submission and review | No persisted draft before submission. Buyer approves initial revision on submit. Independent Admin review is mandatory. Opening, repeated unchanged saves, numeric and text normalization, and unrelated metadata preserve approval and review. |
| Revision and authorization | Material lot, commercial and schedule updates archive the prior state. Buyers see which areas changed. Stale buyer and Admin decisions fail. Concurrent edit and sign-off never approve the wrong revision. Existing company, employee and session authorization persists. |
| Schedule and conversion | Admin edits IST start and duration; invalid values fail. Exact approved start, end, duration and lot values persist. Conversion at or after start, including a clock change within conversion, leaves no partial auction or invitations. Concurrent conversion creates at most one auction. |
| Operations and migration | Previously accepted 0A.2 schema upgrades without invented approvals or auction changes. Scheduled auctions launch through the ticker at their authorized start. Live extension, tender amendments, vendor access and invitation workflows retain existing browser coverage. |

The owner-run initial stage `NexTrade-QA/phase0a2-manual-corrections-4NOvvb` passed archive, extraction, both typechecks, both builds and both fingerprints, with 3 tender and 20 browser checkpoints. The backend source matches that verified stage. This evidence is retained separately from the frontend refinements. Manual acceptance is pending.

### 0A.3 manual UI refinements · pending verification

| Area | Focused evidence required |
| --- | --- |
| Wizard | Connector geometry passes through each circle center at every stage on desktop and mobile. Labels remain centered. Completed marks and coloring advance and revert correctly. Forward, Previous Step and completed-step navigation retain draft input. |
| Admin Builder | Shared company selector overlays the form without layout shift. Same-name companies are disambiguated, keyboard and outside dismissal work, and GSTIN search selects the immutable company ID. ID generation, regeneration, company vendor pool and edit lock still work. |
| Amendment | Labelled date and duration align on desktop and stack on mobile. Form and footer fit the viewport. Existing justification validation, category changes and persisted amendment payload remain correct. |

Owner runs `tests\run-phase0a3-ui.cmd` for the frontend typecheck, fresh frontend build, fingerprints and focused browser results. No new manual pass is recorded.

Owner stage `phase0a3-ui-IZvKdF` passed the typecheck, frontend build and both fingerprints. All wizard geometry and navigation assertions passed. The Builder test read its ID before the asynchronous generation response. The corrected test verifies the response and waits for the exact rendered value. Builder completion, the amendment browser check and manual acceptance remain pending.

Owner retry `retry-VIfDUL` reached Builder regeneration and timed out waiting for its response. Initial and selected-company ID checks had completed. The separate, explicitly named Regenerate control and its focused browser assertion remain pending verification on a fresh frontend build.

Owner stage `phase0a3-ui-bQuRmi` passed both fingerprints, frontend typecheck and build, and the wizard and Builder checks, including regeneration. The modal itself fit the 390 px viewport, but the enclosing page overflowed. The dashboard tab strip is now responsive. The focused check retains page-wide overflow assertions and also checks the dashboard before opening the modal. Amendment submission and manual acceptance remain pending.


### 0A.3 amendment and notification acceptance

Earlier owner evidence remains passing for that source. The original 0A.3 stage is `phase0a2-manual-corrections-4NOvvb`. The later UI stage is `phase0a3-ui-cyLnXB`, with all seven checks at exit 0 and three browser journey results in `phase0a3-ui.log`. Manual acceptance stayed open after the owner reported the findings below.

| Check | Required evidence for the amended source | Status |
| --- | --- | --- |
| Review and decision | Current/proposed values by supported category, confirmation before apply, stale review and repeat decision denial, recorded Admin remarks and resulting SQLite values. | Pending owner run |
| Company history | Newest-first bounded results, page navigation and search/status, separately stored requested and applied values for successive amendments, legacy unknown values, and foreign-company exclusion. | Pending owner run |
| Notification navigation | Admin amendment, tender submission and specification approval reach their records. Customer amendment decisions open authorized history details. Missing record fallback, read-on-click and repeat-count stability. | Pending owner run |
| Reschedule | Reject invalid, current, elapsed and stale requests. Apply eligible future requests with exact submitted or preserved duration. Tender approval and conversion regressions remain covered by the focused tender suite. | Pending owner run |
| Build and manual gate | Backend/frontend types, fresh builds and matching fingerprints. Then owner acceptance of responsive Admin and customer journeys with the backed-up synthetic fixture. | Pending |

Owner command `tests\run-phase0a3-amendments.cmd`. Record the returned stage, logs, fingerprints and decisions after execution.

Owner stage `phase0a3-amendments-9OUap7` passed both typechecks, builds and fingerprints. The focused HTTP/SQLite assertions passed. The browser timed out at the visible confirmation check after reopening the review from a read notification. Confirmation, later browser assertions and the subsequent tender suite remain unverified. The test-only retry uses the same staged build with explicit reopening checks and failure diagnostics. Manual acceptance remains pending.

Owner retry `retry-xSIMuh` confirmed a browser failure at the pre-confirmation SQLite assertion. A single staged approval click changed duration from 75 to 90 and closed review. The correction removes implicit form submission, and the test requires both unchanged duration and pending status until explicit confirmation. The new application source, downstream tender regression and manual acceptance remain pending.


### 0A.3 final verification and acceptance

| Stage | Owner evidence | Result |
| --- | --- | --- |
| Tender workflow | `phase0a2-manual-corrections-4NOvvb`, `PHASE_0A3_AUTOMATED_PASSED` | 10 named checks passed |
| UI refinement | `phase0a3-ui-cyLnXB`, `PHASE_0A3_UI_AUTOMATED_PASSED` | 7 named checks passed |
| Amendment and tender correction | `phase0a3-amendments-7uQdab`, `PHASE_0A3_AMENDMENTS_AUTOMATED_PASSED` | 10 named checks passed, including typechecks, both builds, fingerprints, amendment and tender suites |
| Owner acceptance | Owner confirmed remaining functionality and approved closure | Accepted at checkpoint level |

The final suite logs record schedule boundaries, precise amendments, migration and legacy values, company-scoped history, actionable notifications, unread count, confirmation before application, tender revision and conversion, automatic launch and live extension. Earlier timeouts, the confirmed first-click application defect and their corrections remain documented. The owner-run Git checkpoint is pending. Add the deferred Phase 9 Edit Auction UI journey to Phase 10 integrated verification. Review the state-based field rules, prepopulation, save/cancel and consequential confirmations.


### 0A.4 focused owner verification

| Coverage | Evidence expected | Status |
| --- | --- | --- |
| P0-04 numeric inputs | Chromium clear/type/blur, leading zeros, decimal values, missing or invalid required fields, integer-only validity, preserved identifiers, exact SQLite values, required field rejection and optional omission through HTTP. CSV validation and persistence also run. | Pending |
| P0-05 schedule and dates | IST preview in New York and consistent buyer display in Tokyo; date-boundary crossing, repeated unchanged edits without drift, revised approval preservation, approved conversion, and vendor PDF text. | Pending |
| UI-02 countdown | Real observer and vendor wait at zero until server opens bidding, correct live effective end, extension, actual vendor decimal bid, reconnect/refresh, near-end urgency and terminal removal. | Pending |
| Adjacent coverage | Existing 0A.3 tender, amendment and focused UI suites, event scoping, report generation and report access. | Pending |
| Final checkpoint acceptance | Owner-run typechecks, clean stage builds and fingerprints followed by synthetic manual QA and explicit owner acceptance. | Pending |

Owner stage `phase0a4-KFsM0f` verified the first 0A.4 build and all five commercial checks. The tender suite failed with a duplicate internal ID during two fixed-clock submissions. The corrected acceptance case forces the old suffix collision and requires two HTTP 201 responses and independent stored tenders with separate public tracking numbers. This case and the remaining suites await a fresh owner-run build. No current manual acceptance is recorded.

### 0A.4 final scheduling input acceptance

Earlier owner stage `phase0a4-6zmWMx` passed all 15 mandatory checks. Preserve the numeric, countdown, PDF, tender UUID, and other accepted evidence. Date input manual review identified the distinction between a correct IST interpretation and an ambiguous control.

| Check | Required evidence for the refreshed frontend | Status |
| --- | --- | --- |
| Primary schedule controls | Named month, hours 01–12, minutes 00–59, AM/PM and explicit IST. No native datetime-local field or exposed seconds. Calendar select, keyboard and month/year navigation, invalid dates, outside and Escape dismissal. | Pending |
| Precision and approvals | Noon/midnight, New York/Tokyo display, unchanged saves preserve seconds and milliseconds, amended schedule is minute-level, buyer approval unchanged for identical selected values and invalidated for a genuine revision. | Pending |
| Integration | Amendment validation and approval, tender conversion, bounded calendar overlay inside the mobile amendment and buyer forms. Backend fingerprint verification, frontend typecheck and fresh frontend production build. | Pending |
| Manual | Owner confirmation of the corrected inputs in the existing synthetic fixture. | Pending |


### Final 0A.4 evidence and owner sign-off

| Evidence | Result |
| --- | --- |
| `phase0a4-6zmWMx` and `PHASE_0A4_AUTOMATED_PASSED` | 15 named checks passed. Retains procurement input, CSV, UUID collision regression, elapsed scheduling, countdown, report and compatibility evidence. |
| `phase0a4-schedule-Cd9NZk` and `PHASE_0A4_SCHEDULE_PASSED` | 10 named checks passed. Archive and extraction, backend fingerprint, frontend types, build and fingerprint, scheduling, tender, amendment and UI. |
| Owner manual checks | Passed 8/8. Admin Builder picker, time selection, calendar, buyer tender wizard, Admin tender review/editing, amendment scheduling, date presentation/validation and overall acceptance. Zero failed, blocked or pending. No observations. |

Checkpoint 0A.4 is verified and owner-approved. The owner-run Git checkpoint is pending.


### Phase 1 foundation owner gate

| Acceptance scope | Evidence required | Status |
| --- | --- | --- |
| A01 and R19 | Fresh and accepted-schema upgrade, repeated startup, native backup restore, failure rollback, SQLite integrity and foreign keys, unchanged procurement snapshot and empty new financial tables. | Pending |
| R04 and R08 money primitives | Integer paise conversion and INR display, positive fees and legal zeros, strict precision and safe bound validation, distinct cash and withholding, one-time reversals and transfer-reference uniqueness. | Pending |
| R06 and R19 draft storage | Company-scoped anchors, immutable versions, no ledger entry on an unaccepted revision, atomic rollback when audit fails, race-proof retry and stale-revision rejection across two SQLite connections. | Pending |
| A03 and procurement compatibility | Active Admin revalidation, rejected ordinary vendor/customer/restricted and deactivated principals, no billing endpoints, existing Admin and buyer data remains available. Run focused company isolation and tender/auction regressions. The later financial authority and launch gates require their own acceptance. | Pending |
| Owner manual acceptance | Start the verified build against the existing backed-up synthetic fixture and confirm existing accounts, companies, employees and procurement operations remain available. | Pending |


### Phase 1 close and quotation supplement

The owner reported all 11 gates passed on `phase1-billing-LBfiUD`. Inspected evidence covers exact paise, fresh/upgrade/reopen and rollback, active Admin authorization, same-name tenant constraints, idempotency and races across connections, immutable versions and ledger references, procurement availability, and the adjacent isolation and tender workflows. The owner accepted Phase 1 as a whole. Individual manual results were not supplied.

| Later gate | Approved quotation coverage |
| --- | --- |
| A21 / Phase 3 | Admin manages versioned issuer settings and separate company billing data. Changes preserve procurement contacts and facilities. Verify employee departure, organization boundaries, legal/tax effective configuration and no GST activation from GSTIN alone. |
| A06, A19 / Phase 5 | Original NexTrade facilitation quotation uses real issuer/customer data and agreed fee. Review draft and awaiting-acceptance PDFs and retrieval paths for absence of bank details, active links and payment prompts. Verify issued snapshots survive profile, terms and logo changes. |
| A08, A10, A11 / Phase 6 | Accepted-only authorized instructions and scoped links. Assert server-side absence or refusal for draft/awaiting, expired, superseded, fully paid, unprivileged and foreign-company scenarios as applicable. Verify bank rotation, historical instructions, late-credit reconciliation and no unauthorized extra payment. |
| A19–A22 / Phases 9–10 | Verify all applicable PDFs and historical regen after issuer/customer updates and future legally approved tax-status changes. Confirm non-GST quotations retain original wording and amounts, and documents remain appropriately scoped. |

The new quotation acceptance cases are scheduled for their designated phases.


### Phase 2 R03 / R14 owner gate

| Scope | Required focused evidence | Status |
| --- | --- | --- |
| A01 migration | Upgrade the accepted Phase 1 disposable schema; retain active and historical procurement data, starter billing and audit records. Backfill reliable authorship, keep unassigned work, avoid manufactured history, reopen safely. | Pending |
| A03 authority | Author and responsible employee are separate; immutable company, same-company active candidates only, denied foreign/deactivated/restricted paths, current mutations move on transfer, existing visibility and tender conversion preserved. | Pending |
| Employee lifecycle | Single assignment and stale rejection, all-or-nothing outstanding transfer, normal transfer-plus-deactivation, emergency revocation, and no automatic reclaim on reactivation. Browser confirms directory controls and assignment history. | Pending |
| A18 notification targeting | Company-wide, individual and explicit recipient lists; private API/read/mark-all/dismissal and socket delivery, company isolation and history across transfer; deduplication, outbox retry and exact email recipients with fake transport. | Pending |
| Procurement and acceptance | Phase 0A.1 isolation and Phase 0A.3 tender/amendment suites, fresh fingerprints and builds. Owner acceptance uses the existing backed-up synthetic environment after automation passes. | Pending |

Owner stage `phase2-responsibility-qTlDIE` passed both typechecks, builds, fingerprints and accepted-schema migration assertions. The employee-directory request failed at the unassigned work check. The scoped work lookup now sorts a named result set and has a direct SQLite assertion as well as the original HTTP assertion. Owner verification of the corrected backend and all subsequent gates remains pending.

Owner stage `phase2-responsibility-TFujOW` verified the backend repair and passed both fingerprints plus the Phase 2 migration, HTTP, SQLite, socket and email queue checkpoints before the browser section. The browser fixture used the API's company path convention for the Admin page. The test now opens the existing Client Directory employee page and checks its response and heading. The original browser assertions and remaining regressions still require owner execution against the same build.

### Phase 2 follow-up gate

The owner confirmed `phase2-responsibility-TFujOW/retry-sMKO97` passed both fingerprints plus Phase 2 responsibility, company isolation, tender and amendment regressions. Earlier typecheck/build and migration evidence remains associated with its original source. The following checks for the final corrections are pending owner execution and focused manual acceptance.

Owner stage `phase2-responsibility-9yB2zv` passed both typechecks, both builds, both fingerprints, the accepted-schema upgrade, and the HTTP reference allocation and rollback checks. The suite stopped at the Buyer B Socket.IO assertion in the staged `phase2-responsibility.log` at line 228 of the test. The updated assertions require exactly Buyer B's own assignment on Socket.IO and email, with no notices for the other company. The targeted retry reuses both builds. Later checkpoints and manual acceptance remain pending.

Owner retry `retry-jIWdgN` verified the fingerprints and passed the corrected Socket.IO and email checks. Chromium stopped at the disabled normal-deactivation action. Retained the mixed-case reference fixture as an ended auction so it tests reference history without introducing unassigned open work. The test explicitly checks that the last-active-buyer guard stays in force until the open unassigned work is resolved. Browser deactivation, independent SQLite writer checks and subsequent suites remain pending on the verified build.

Owner retry `retry-UXPemo` passed both fingerprints and the responsibility, Builder and amendments UI, commercial, and registration suites, including normal deactivation and the independent SQLite writers. The UI polish suite failed at the second activity page because page 1 rows remained briefly visible under the new page number. Owner verification of the activity dialog correction and the remaining suites is pending. The earlier pass evidence applies to unaffected workflows.

| Area | Automated evidence required | Owner manual check |
|---|---|---|
| Assignment and shared company selection | Phase 2 responsibility and 0A.2 UI checks cover query, keyboard, selected ID, clear, reassign, departure, bounds and private company selection | Review employee assignment, reassignment, deactivation and same-name company selection |
| Builder | 0A.3 UI and 0A.4 commercial checks replace manual reference regeneration with an empty fresh form, responsive overlay, explicit company, company-scoped supplier and recipient options, delayed responses, cancel with no allocation, edit lock and server-returned reference | Open a fresh Builder, change companies, publish a disposable event and reopen an existing event |
| Reference and compatibility | Phase 2 checks cover simultaneous requests across same-name companies, independent SQLite writers, case-variant lookup, retired IDs, rollback, immutable edits and approved conversion with a working observer link. Company isolation, amendment and PDF access checks rerun on the changed build | Confirm the returned reference identifies the new auction and historical references still open |

**Phase 2 accepted.** The owner reported `PHASE_2_RESPONSIBILITY_PASSED` on `phase2-responsibility-BRaJ8C`. Its logs cover the corrected employee activity pagination, company isolation, tender and amendment workflows, four PDF access checks and eight Admin API tests. Earlier `phase2-responsibility-9yB2zv/retry-UXPemo` logs cover the unaffected responsibility, Builder, commercial and registration gates. The accepted stage reused the unchanged backend and rebuilt the frontend for the pagination correction. Current source and accepted-stage fingerprints match as recorded in [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

Owner manual acceptance was 10 of 10. The owner marked integrated employee search, consistent assignment and transfer selectors, deactivation replacement selection, the compact company selector, a blank company on fresh Builder entry, dependent selection reset, automatic reference allocation, preservation of existing references, employee activity pagination, and overall UI and functional acceptance as passing. No observations were supplied. Checkpoint commit confirmation remains pending.

### Phase 3 gate
Phase 2 commit bbff489 is confirmed. Phase 3 remains pending owner-run verification.

| Scope | Evidence required |
|---|---|
| A01, A03, A21 | Disposable upgrade from accepted Phase 2, reopen and foreign-key integrity, no fabricated commercial records, private separate issuer and customer configuration, immutable logo assets, validation, responsive Admin workspace and shared searchable controls. |
| A10, A17 | Active Admin authentication, password-confirmed PIN setup/change/reset, salted hashes and redaction, parallel persistent lockout, exact expiry, replay and rollback, cancel or Enter without mutation, string account numbers, masked history and access rejection. Phase 6 verifies unpaid-link rotation, affected notifications, paid historical instructions and outdated-transfer reconciliation. |
| A03, A04, A12, A14, A18 | Exact positive global fee, inherited and explicit zero policy overrides, no agreement creation, eligible PIN-protected contacts, individual notification and outbox scope, no inherited procurement authority, revocation without reactivation restoring authority. Phase 1/2, isolation and tender regressions cover existing records and workflows. |

### Mandatory Phase 5 quotation gate
Implement the [approved eight-section A4 design](QUOTATION_DESIGN_SPEC.md) for draft and accepted quotations. Verify extracted data and exact totals, IST and version labels, authorization and Option B, historical profile/logo/policy/terms snapshots, long-content pagination and stable filenames. Owner reviews generated A4 samples for layout, usable content and status-dependent instructions. Phase 9 remains final presentation refinement.

### Phase 3 correction gate
The owner reported all 13 original Phase 3 checks passed on phase3-settings-Prge5I. The original logs cover migration, settings, PIN, contacts, isolation, existing procurement and browser journeys. The following targeted checks remain pending.

| Correction | Required automated evidence |
|---|---|
| Logo and branding | Decode PNG, JPEG and WebP. Accept a wide 2172 × 724 file over the prior limit and verify dimensions, alpha, bounded storage and PDFKit compatibility. Reject excessive bytes or pixels, malformed and unsupported content. Verify selection and drag-and-drop preview, replacement, removal, discard, authenticated historical bytes and minimal current-only public branding across portals and account pages. |
| Company billing profile | Suggest organization name, GSTIN, email and telephone where present. Preserve missing values, separate saved profiles and procurement independence. Verify confirmed copying, draft-only changes, unsaved-switch protection and stale-response isolation. |
| Audit history | Verify filtered server paging, IST range validation, mobile table, details, accurate available changes, missing previous data, masked bank data and Admin-only access. Test loading between pages without stale rows. |
| Regression | Phase 3 original settings and PIN, bank and contact checks, registration, company isolation and HTTPS checks on the corrected build. Preserve the original evidence. |

The owner’s first dependency install stopped before the correction suite when npm 11.6.2 invoked the SQLite source-build lifecycle without Visual C++. The scoped retry installs the published native packages and the runner checks both SQLite and Sharp on the owner’s runtime before proceeding. No correction suite has run yet.

Owner stage `phase3-corrections-qkAVA4` verified native SQLite and Sharp, typechecks, builds and fingerprints. The new suite passed its image/PDF and scoped settings/audit API checkpoints. The browser file chooser assertion stopped on a strict locator ambiguity. Both browser tests now identify the file input within the labelled upload region. No application source changed. Remaining checks await the same-build retry.

Owner retry `retry-iIve71` passed the shared branding and logo browser checkpoint after both API checkpoints. The saved-profile browser check stopped at the populated address locator. Corrected the Playwright locator without changing the exact address value assertions or application source. Customer billing and audit browser completion and remaining regressions are pending.

Owner retry `retry-jlvhIm` passed the same checkpoints and the selected company’s legal-name assertion. The refined address locator still timed out because its whitespace condition was incompatible with the wrapped textarea’s concatenated DOM text. The next retry uses the label’s textarea structure and checks the same exact saved and suggested values. Documentation changes have no effect on execution.

Owner retry `retry-5rXPPE` reached the delayed-response scenario after passing the billing-address, company-detail reuse and unsaved-switch assertions. The browser helper now explicitly opens the company picker before typing a name that matches the selected company. Delayed-response isolation, audit browser pagination and subsequent regressions remain pending.

Owner retry `retry-P7ZFKo` passed the full customer billing profile browser checkpoint and reached the audit company filter after verifying search and masked bank details. The browser locator now follows the shared picker’s ARIA link to its page-level listbox. The filtered results and audit pagination checks remain required.

Owner retry `retry-Nb5IEP` passed the complete correction suite, then failed the original Phase 3 malformed PNG regression. The application accepted a file with an invalid ending. Added strict PNG chunk, checksum and terminator validation before decode, and added focused negative tests without changing the original assertion. The backend-only rebuild and final regression checks await owner execution. The passed non-image findings remain recorded.

### Phase 3 owner acceptance

The owner accepted the original 13 checks on `phase3-settings-Prge5I` and the final 14 on `phase3-corrections-VHolac`. The final marker was `PHASE_3_CORRECTIONS_PASSED`. Final evidence covers archive and extraction, verified frontend typecheck and asset reuse, native module checks, backend typecheck and build, both fingerprints, and the correction, billing settings, registration, isolation and HTTPS suites. The accepted stage and current working build inputs match as recorded in [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

All 18 manual checks passed. The owner confirmed original upload, preview, persistence, replacement/removal/discard, Admin branding, other portal branding, fallback branding, company information reuse, saved billing profile preservation, explicit company detail reuse, company switching, profile layout, audit table presentation, search/filtering, historical details, audit pagination/security, billing settings/security and overall acceptance. No failures, blockers, pending items or observations were reported. The checkpoint commit awaits owner confirmation.

### Phase 10 clean native dependency gate

Verify a reproducible installation from the committed lockfile on clean Windows x64 and the intended production runtime and OS. The extracted release must load and exercise the pinned SQLite and Sharp native modules, start successfully and pass its production smoke checks using its own dependencies. Capture OS, architecture, Node and npm versions and actual execution evidence. QA junctions and existing dependency trees cannot satisfy this gate. Document tested installation and recovery commands. Phase 3 establishes working native modules on the owner’s current QA runtime. Proof of a clean install and extracted production startup remains pending.
## Phase 4 focused verification · 2026-12-12

| Gate | Prepared coverage | Evidence |
|---|---|---|
| A01 / R19 | Disposable Phase 3 database upgrade, rerun, foreign-key check, no fabricated initial acceptance, immutable fee history. | Pending owner run. |
| A02–A04 / R02–R04 | Same-name companies, initial REST, SPA and socket restrictions, external observer access, role and organization scope, strict paise, opposite-party response, terms checkbox, version checks, idempotent replay and concurrent contact acceptance. | Pending `phase4-fees`, `phase0a1-isolation`, `phase0a2-registration` and `phase2-responsibility`. |
| A05 / R05 | Controlled server clock, 30/10 boundary, seven-day counteroffer, last-day proposal, no-proposal renewal, genuine rejection/expiry, explicit suspension and existing-fee continuation, persistence across close and reopen. | Pending `phase4-fees` and owner acceptance. |
| A18 / R14 | Billing-contact-only approval notice and email queue, company scope, read-state and existing Socket.IO notification isolation. | Pending `phase4-fees` and `phase2-responsibility`. |
| A20–A21 / R16, R18 | Search and same-name selection, mobile buyer restricted screen, confirmation and affirmative terms, proposal, counteroffer and approval, unlock and IST. Manual UI evidence and legal publication review are separate. | Pending `phase4-fees` and owner UI acceptance. |
| A22 / R22 | Both typechecks, fresh backend and SPA builds, fingerprints and affected tender/procurement/registration/isolation/realtime regressions. | Pending `tests\run-phase4.cmd`. Phase 3 owner evidence remains bound to `02d436a`. |

### Phase 4 interface correction evidence

Historical Phase 4 build `phase4-fees-MfHHEB` completed 14 automated checks with `PHASE_4_FOCUSED_PASSED` per the owner. Manual acceptance was withheld. The corrected build is pending.

| Gate | Focused correction coverage | Status |
|---|---|---|
| A02–A04 / R02–R05 | Directory queue counts and filtering, same-name company and contact disambiguation, scoped contact-management link and protected designation, ordinary buyer restrictions, state-specific proposal, counteroffer and rejection, existing transaction checks. | Pending `phase4-fees`. |
| A18 / R14 | Scoped notification-triggered refresh, no second socket architecture, agreement unlock without manual refresh, existing notification and company isolation regressions. | Pending fee, isolation and responsibility suites. |
| A20–A21 / R16–R18 | Touch-width onboarding, terms reader and unchecked assent, shared amount entry and confirmation, history pagination, keyboard help, grace label and retained value. | Pending corrected automated evidence and owner UI acceptance. |
Correction stage `phase4-corrections-cSbHqs`: owner evidence passed staging, native dependencies, both typechecks, both builds and both fingerprints. `phase4-fees.log` records a Playwright locator collision at the Verification Grace field after the initial commercial assertions passed. The locator now selects the numeric control by role. Corrected suite results, remaining regressions and manual acceptance are pending.

Retry `retry-HpkoRt` passed the commercial browser workflow and Grace checks. History pagination fixture setup then failed with `TypeError: The database connection is not open`. Corrected the test fixture to prepare the insert on the upgraded connection. Pagination, restart, remaining regressions and manual acceptance still require execution evidence.
### Phase 4 final polish and Phase 4A entry

The owner reported `PHASE_4_CORRECTIONS_PASSED` and the three suite logs in `retry-D4VXR9` corroborate it for the prior build. The final polish suite adds restricted and unlocked navigation, active-state checks, dashboard-only tender creation, responsive containment, contact and history disclosures, cross-page history search and tenant-scope checks. Final evidence is pending. The Phase 4A vendor inventory and verification evidence remain pending Phase 4 commit confirmation.

Polish stage `phase4-corrections-mKHzGx` passed both typechecks, both production builds and their fingerprints. The browser assertion read the navigation before the SPA render caught up with the new URL. It now waits for the corresponding rendered attribute at each transition. The corrected test and the remaining suites have yet to run.

#### Final Phase 4 acceptance

Accepted build `phase4-corrections-mKHzGx`, final retry `retry-Rramqm`. Owner reported `PHASE_4_CORRECTIONS_PASSED` and 12 named automated checks passed across the build and retry. Final fee workflow, searchable bounded history, restart, tenant isolation and responsibility logs were inspected. Source and build-input SHA-256 `62ee2856d591a6c23c0c014b13e1bfe3fa8bf9650f80eb71bdc1fa29918150d2` matches the accepted stage. Backend, frontend source and frontend asset fingerprints match their markers.

| Owner manual checkpoint | Result |
|---|---|
| Customer navigation | Pass |
| Active navigation state | Pass |
| New Tender placement | Pass |
| Customer fee agreement layout | Pass |
| Admin fee agreement layout | Pass |
| Billing contact presentation | Pass |
| Terms and agreement history | Pass |
| History search and pagination | Pass |
| Automatic state updates | Pass |
| Overall Phase 4 acceptance | Pass |

Owner total 10/10, zero failed, blocked or pending, and no observations. Phase 4A evidence is pending Phase 4 commit confirmation.

### Phase 4A vendor functionality inventory and verification

Entry checkpoint `e6ad817`. The existing capabilities and planned evidence below are based on source and test inspection. Phase 4A execution and owner UI acceptance are pending.

| Existing capability | Source and Phase 4A evidence route | Status |
|---|---|---|
| Vendor login, logout, authenticated profile and KYC eligibility | `auth.routes.ts`, `auth.ts`, `vendor.routes.ts`. Independent Playwright sessions plus HTTP login, invalid PIN, pending and deactivated vendor, expiry, revocation and fresh-login regression. | Pending |
| Full KYC, placeholder email verification, pre-verified PIN setup and Admin approval | `vendor-onboarding.ts`, `VendorOnboarding.tsx`, Admin vendor routes. Existing onboarding suite covers actual HTTP and SQLite with simulated email. New Playwright journey covers pre-verified activation. | Pending |
| Vendor dashboard, current auction states, terms and lot details | `VendorDashboardApp.tsx`, `VendorBiddingApp.tsx`, `/api/vendor/tenders`, `room-state`. Dedicated tenant and invitation portfolio checks, same-name vendors, signed-out cases, narrow and desktop browser sessions. | Pending |
| Scoped invitation links, reports and credential renewal | `public.routes.ts`, `auction-invitations.ts`, `vendor.routes.ts`. HTTP covers expired and regenerated links, foreign accounts and independent room and PDF authorization. | Pending |
| Primary bidding seat, anonymous competitor events, controls and clock | `auction-socket.ts`, `clock-ticker.ts`, `auction-repository.ts`. Real browser bidding and simulated connection loss, socket and SQLite checks for valid and rejected bids, bidder identity, independent auctions, hard-stop cap, extension, cancellation and restart. Rejoin regression preserves seat-transition coverage. | Pending |
| Vendor certificates, cancellation notices and own bidding history | `vendor-report-generator.ts`, `/api/vendor/reports/:auctionId`. Browser download, direct authorization checks and extracted PDF text for own bids, excluded rival bids and reserves. Property regression covers bounded PDF generation and bid persistence. | Pending |
| Invitation and OTP email, auction status and private bidding alerts | `email-service.ts`, `sockets/auction-events.ts`, `auction-socket.ts`. Existing simulated email tests plus scoped vendor Socket.IO events. `notifications.ts` exposes a persisted feed for Admin and customer realms, so vendor unread counts and per-user read state are inapplicable. Rich vendor amendment and reminder delivery remains a Phase 9B scope review. | Pending / inapplicable as noted |
| Four-auction smoke workload, configurable down to three | Dedicated concurrent Socket.IO checks observe acknowledgments, median, p95 and max timings, disconnects, process resource figures and bid persistence. Actual target Intel Core i3 capacity verification stays in Phase 10. | Pending |
| Additive persistent synthetic vendor fixtures | Disposable run exercises repeatable provisioning, refresh and history preservation. Owner-run manual launcher validates the build and database marker, makes a backup and appends synthetic credentials locally. | Pending |

No defect is confirmed by this inventory. Bid validation currently accepts finite positive numeric amounts within the applicable ceiling and decrement. Phase 4A keeps the existing precision behavior.

First Phase 4A run `phase4a-vendor-m3sRkH`: native dependency check and both fingerprints passed. The new suite passed its fixture/API/PDF and browser blocks. The schedule test was blocked by a seat reserved for the earlier browser login during its reconnect grace. The fixture now gives the schedule test an independent room and requires a primary seat before exercising the clock guard. The clock, remaining dedicated checks and subsequent named suites are pending.

Retry `retry-SeGG2O`: dedicated `phase4a-vendor` passed, including scoped Socket.IO, pre-start and terminal bidding restrictions, browser reconnection, PDF scope and restart persistence. Concurrency output recorded 4 auctions, 3 vendors, 8 sockets, 16 measured bids, 8 accepted, 8 expected rejections, 0 unexpected failures and 0 unexpected disconnects. Acknowledgments were 2.93 ms median and 10.23 ms p95 and maximum. `onboarding-regression` failed in the old test setup and then logged a Windows libuv exit assertion. Updated fixture activation, responsibility and auction-reference handling preserve all onboarding assertions. Onboarding and subsequent legacy suites await retry. Persistent manual QA remains pending.

Final remaining-suite logs from `phase4a-vendor-m3sRkH/retry-rJeo8p` show passing native dependency and build fingerprint checks, 33 onboarding checks, 12 vendor revocation checks, 10 same-socket role-transition checks, 10 auction-event scoping checks and 14 property, boundary, stress and migration checks. Combined with `retry-SeGG2O`, automated Phase 4A verification is complete on this stage. The mandatory persistent synthetic fixture operation and owner manual checklist are pending.

Final correction gate pending. Owner confirmed persistent fixture preparation. The targeted Chromium test exercises ordinary and keyed URLs, authorized entry, generic denial with retained vendor identity, return to hub, logout, safe redirects and plain-text onboarding. Prior concurrency and seat evidence applies to unchanged logic. PIN recovery tests are inapplicable because the workflow does not exist.

Stage `phase4a-corrections-2mBQuN` passed preflight, typechecks, builds and fingerprints. Navigation verification stopped after successful login because Chromium discarded the response body during navigation. The test now checks the actual browser navigation destination and the successful login status. Corrected navigation and the remaining regressions are pending.

Final retry `retry-u96DSi` passed vendor navigation, 33 onboarding checks and 12 revocation checks on the same verified stage. The owner approved Phase 4A for progression. The owner-reported fresh-login seat state after explicit logout remains open and is carried forward to the preliminary Phase 5 correction and its final checklist. No individual manual pass counts were supplied for this closure.

### Phase 5 focused gate

| Gate | Prepared owner-run evidence | Status |
|---|---|---|
| Seat / Phase 5 preliminary correction | Valid transport reconnect, explicit logout with the socket connected or detached, voluntary release, and another session’s exclusive seat. | Pending `phase5-vendor-seat`. |
| A06 / R03–R06 | Linked source, fixed company fee, immutable versions, scope, explicit acceptance, replay, concurrent requests, expiry and nonretroactive replacement. | Pending `phase5-quotations`. |
| A19–A21 / R16–R18 | Direct PDF authorization, frozen branding and profiles, no bank details before acceptance or on expired/superseded documents, accepted bank snapshot, extracted amounts and rendered A4 samples, and buyer Chromium acceptance. | Pending `phase5-quotations` and owner visual acceptance. |
| A22 / R20 | Backend/frontend typechecks and fresh verified builds, direct auction path and historical scope regression, and tender review, spec approval and conversion preserving the prelinked obligation. | Pending focused runner. |

Owner reported all twelve checks passed on `phase5-quotations-g9fA1Y`. Local seat, quotation and tender logs corroborate those suite results. The owner rejected the PDF appearance during manual review, so the new design and commercial workflow need separate acceptance.

| Correction gate | Evidence prepared | Status |
|---|---|---|
| A01 / R19 | Upgrade from the original verified quotation schema and restart with an accepted legacy quote and unchanged snapshot and acceptance. | Pending owner run |
| A06–A07 / R04–R06 | Tender draft then automatic issue after current approvals, direct issue, missing prerequisites, keyed HTTP replays, recipient isolation, conversion with one obligation, declined intake archive. Financial launch authorization stays Phase 7. | Pending owner run |
| A04, A06, A19 / R04, R06, R11, R17 | Standalone draft and acceptance, quantity and range validation, independent company scope, multiplication, historical amount after a fee change, explicit acceptance and no financial ledger entry. Future fulfillment remains Phase 6. | Pending owner run |
| A19–A21 / R16–R18 | Eleven actual PDFs/PNG renders, normal versus stress layout, right-aligned amounts, correct terms and bank visibility, historical branding, Chromium navigation, procurement context and Admin token creation. | Pending owner run and visual approval |
| A03, A04, A22 | Fresh Windows build, verified fingerprints, scoped isolation, fee, and tender regressions. The prior dedicated vendor bidding-seat evidence applies to the unchanged seat code and test. | New checks pending |

`phase5-corrections-Hjsb1m`: Owner verified both typechecks, both builds and both fingerprints. A19 stopped at the first draft alignment assertion because Xpdf page-layout extraction moved amounts to separate lines. Table-mode inspection of the saved PDF associates both INR 5,000.00 amounts with their original rows. Updated the test to check amounts and rightmost-column alignment using the installed extractor's table-aware output. The same build can be reused. Remaining automated suites and manual/visual acceptance are pending.

`retry-NXCdU0`: The draft and issued samples passed one-page A4 and alignment checks. The normal accepted sample failed at two pages because only the sign-off and correspondence address landed on its last page. Adjusted section spacing and sign-off arrangement without reducing font sizes or changing access to bank details. A19 and the remaining suites require evidence from a fresh build. Owner visual approval is pending.

`phase5-corrections-mIG4hX`: Both typechecks, builds and fingerprints passed. The revised accepted PDF and six other samples passed the shared one-page and amount alignment checks and rendered successfully. The expired sample's explicit status assertion failed on a line break within its status value. The test now requires the same complete wording across that whitespace. Replay on the same build. The later checks and manual acceptance remain pending.

`retry-K4a3Oa`: The first seven samples still render. Page-layout extraction interleaves an unrelated GSTIN from the left column between the two status lines. The saved expired PDF has the complete status in consecutive content-order lines. The test now verifies those consecutive lines directly and retains the expired API status, no-bank-details and rejected-acceptance checks. The unchanged build still awaits the remaining verification.

`phase5-corrections-mIG4hX/retry-TtoSgM`: Owner reported all 13 named checks passed. Local quotation, tender, fee and isolation logs confirm the passing suites. The owner accepted the overall PDF structure and requested the following final checks against fresh application and test inputs.

| Gate | Prepared evidence | Status |
|---|---|---|
| A19 / R17 | Custom and default logo output, corrupt-logo fallback, distinct original/new logo dimensions, immutable issuer and customer snapshots, labelled contacts, one-page A4 and long-content continuation. | Pending owner run and visual inspection |
| A18 and A21 / R14, R16 | Desktop, intermediate and narrow notification placement, long-feed scrolling, keyboard dismissal, mark-all and live unread delivery, notification deep link and customer isolation. | Pending owner run |
| A21 / R16 | Admin Billing sections and deep links, aligned inputs in three directories, role-specific empty states, visible token creation through Admin and authorized customer acceptance. | Pending owner run and manual acceptance |

`phase5-corrections-q7xyoI` is the final owner-accepted Phase 5 build. The owner reported 11 named passes. Final local logs record passing quotation/PDF/Chromium and isolation suites. The source, build inputs and focused test copies match the verified stage. Phase 5 is owner-approved for progression with the reported draft cancellation and financial logo observations carried forward. Individual manual checklist outcomes remain unrecorded. The Phase 6 matrix must continue to cover pending versus verified payment, role and company scope, exact quote version, bank rotation, duplicate references and concurrent decisions, cash and TDS reconciliation, PIN-protected reversals, immutable receipts, and exact verified token issuance and available count.

### Phase 6 focused gate

| Gate | Evidence prepared | Status |
|---|---|---|
| A01 / R19 | Existing quotation migration and isolation regressions on the new additive schema, no manufactured prior debts, receipts or tokens. | Pending owner run |
| A08–A10 / R07–R08 | Real browser submission and verification, same-company roles and cross-company access, reference normalization, pending state, duplicate and legitimate resubmission, independently entered cash and TDS, partial/excess/unallocated credit, bank rotation and audited PIN reversal. | Pending owner run |
| A11 / R13 | Signed-out browser finance journey, token hash, expiry, replacement and replay, revoked and stale bank credentials, one pending reference, and no customer-session or unrelated quote access. | Pending owner run |
| A15–A16 / R11–R12 | Indefinite available purchased tokens after full verified settlement, separate cash and TDS lineage per ordinal, no fulfillment on unpaid/partial/rejected claims or duplicates, and availability after reversal. Redemption and refunds stay in their assigned phases. | Pending owner run |
| A19–A22 / R16–R20 | Dedicated Payments and Tokens pages, real browser views and isolation, six A4 financial PDF samples, historical/default/logo checks, fresh backend/frontend typechecks, verified builds and native dependency smoke. | Pending owner run and manual acceptance |

`phase6-payments-BcvxBl`: Native preflight, both typechecks, both builds and both fingerprints passed. The payment suite rendered the pending acknowledgment and partial/TDS receipt, then stopped after the Admin browser tried to verify a credit with the optional TDS field blank. The verifier now treats blank optional TDS as zero and continues to reject malformed values. Both cases are included in the focused test. The corrected application and remaining checks await owner execution.

`phase6-payments-VnwrXm`: The owner passed native checks, typechecks, fresh builds, fingerprints and `phase6-payments`, including six rendered payment documents. `phase5-quotations` failed because its Phase 5 schema assertion expected no entitlement tables, while the Phase 6 migration creates three. The same regression now checks that accepted unpaid quotations create no ledger entries, entitlement rows or available tokens on the Phase 6 build. Phase 5 schema coverage remains intact. Quotation and isolation regression outcomes and visual/manual acceptance are pending.

The owner confirmed `PHASE_6_PAYMENTS_PASSED` on the same build with `retry-rF3aaj`, 12 named passes in total. Local quotation and isolation logs confirm the remaining passes. The new company-oriented corrections have separate acceptance evidence.

| Correction | Prepared verification | Status |
|---|---|---|
| Admin Payments and pending queue | Duplicate-name IDs and server-wide company sums, scoped records, search and page boundaries, reported claims filter, routed approval and rejection, same-quote scope, browser refresh and back, reconciliation and audit views. | Pending owner execution |
| Admin and customer Tokens | Company summary counts, pending purchases separate from available tokens, authorized funding and receipt navigation, rejected/partial/full/reversed issuance, same-company and cross-company visibility. | Pending owner execution |
| Receipt reconciliation and branding | INR 8,000 actual cash, INR 7,800 allocated cash, INR 200 verified TDS, INR 200 excess cash, exact immutable token attribution, default branding family, and separate configured/historical logo PDFs. | Pending owner execution and visual acceptance |

### Phase 6 final acceptance

All 12 named automated checks passed per owner on `phase6-corrections-lfBtEm`. Saved payment, quotation and isolation logs confirm the suite results. Application/build inputs and focused tests match that build. The directory has automated coverage. Its individual manual status below remains pending.

| Owner manual check | Result |
|---|---|
| Admin payment directory | Pending |
| Dedicated company payment page | Pass |
| Pending verification queue | Pass |
| Admin token directory | Pass |
| Company token details | Pass |
| Customer token interface | Pass |
| Document branding and reconciliation | Pass |
| Overall Phase 6 acceptance | Pass |

Owner approved closure with 7 passes, 0 failures, 0 blockers, and 1 pending. No additional observations were reported. Phase 7 development awaits confirmation of the Phase 6 checkpoint commit.

### Phase 7 financial authorization · 13 December 2026

| Requirement | Evidence prepared for owner execution | Status |
|---|---|---|
| R06, R09, A06–A07 | Current-version launch gate, automatic and manual controls, unpaid and pending arrangements, external observer denial through HTTP and Socket.IO, cash authorization, missed start and reschedule, original quotation association. | Pending |
| R08–R09, A08–A09, A12–A13 | Exact deadline from acceptance, preserved policy after a settings change, concurrent last-slot approvals, reasoned extension, verification grace boundaries, rejection and retry behavior, settlement and release, verified-payment reversal after start. | Pending |
| R11 and A15 | Company-only token selection, real purchase and payment verification, concurrent reservation of a single available token, conflicting cash submission, one committed consumption, original purchase provenance and protection against reversal of allocated tokens. Restoration and refund cases remain Phase 8. | Pending |
| R14, R16 and A18, A21 | Browser request and approval queue navigation, duplicate-name company directory, contextual arrangement controls, vendor and employee response scope, prior individual notification and payment regressions. Delivery and layout require owner review. | Pending |
| R19, R20, A01, A22 | Additive upgrade of isolated Phase 6 SQLite, no synthetic backfill, integrity check, actual HTTP and Socket.IO, restart, both typechecks, fresh production builds and fingerprints. Phase 6, quotation, isolation and fee regressions run in the same isolated build. | Pending |

Owner stage `phase7-authorization-WAVB9U` passed native preflight, both typechecks, both builds and both fingerprints. The focused suite stopped at the browser pay-later submission because the fixture configured the trusted loopback origin too late. The test now initializes the origin before server creation and checks the POST response as well as the original UI assertion. Retry and subsequent suites are pending.

Owner retry `phase7-authorization-WAVB9U/retry-NyoJ4A` passed both fingerprints and reached the first payment claim after the browser request, queue navigation, concurrent approval and deadline extension assertions. The claim failed on the fixture's hard-coded bank revision. The updated fixture uses the actual configured revision and checks that stale receiving instructions are rejected. Focused completion and the later regression suites remain pending.

Owner retry `phase7-authorization-WAVB9U/retry-w5SZPr` verified the stale bank response, successful claim, and grace time boundaries up to the launch-reason assertion. The test now uses a schedule that overlaps the simulated grace window and retains a separate check for elapsed schedules. Focused completion and the subsequent suites remain pending.

Owner retry `phase7-authorization-WAVB9U/retry-5yEpjG` passed the credit, grace, cash and token checkpoints and the database assertions after restart. The first post-restart HTTP request failed at the transport layer with `ECONNRESET`. The fixture now closes each HTTP connection so requests after a same-origin restart use new sockets. Post-restart HTTP and Socket.IO checks and subsequent regressions remain pending.

Owner retry `phase7-authorization-WAVB9U/retry-MvCIhA` verified the Phase 7 focused suite, payments, quotations and company isolation on the same build, including restart and Socket.IO. The remaining `phase4-fees` check requires a test-only historical observer fixture correction because financial authorization now applies to upcoming auctions. The fee suite retry and owner manual acceptance are pending. The archived typechecks, builds and passing suites remain valid.
### Phase 7 corrections · 14 December 2026

Historical baseline accepted for functional reuse, `phase7-authorization-WAVB9U` with `retry-MvCIhA` and `retry-PLkjou`, 14 named automated passes. Owner visual acceptance rejected the presentation. The changed source requires its own isolated verification.

The correction runner writes `phase7-coverage.json` and `phase7-coverage.md`. Each requirement group records its named gate and actual execution status. Browser checks and screenshots cover disabled, enabled, pending, approved, rejected, capacity-exhausted, overdue, grace, available tokens, reserved and consumed tokens, and ready and held schedules. Owner visual acceptance and the Phase 10 host and clean-install gates are separate. New build, focused and affected regression results are pending.

Stage `phase7-corrections-63TKEG` passed build gates and reached the expanded visual fixtures after passing the core authorization, restart and isolation checkpoints. The visual token setup paid half the quotation and correctly produced no available batch. The fixture now verifies the full amount from the live payment record before asserting issuance. The visual browser checks and affected regressions remain pending the retry.

Retry `phase7-corrections-63TKEG/retry-LaX4Z9` reached the Admin directory filter after passing visual fixture setup and directory pagination. The test timed out on its exact Eligibility label locator. It now checks the combobox, selected value, URL state and filtered results. Later browser scenarios and affected regressions remain pending.

Retry `phase7-corrections-63TKEG/retry-psNofv` located the combobox and reached the immediate value assertion. The test now synchronizes with URL navigation and the server response before checking the rendered results and value. Completion remains pending owner execution.

Retry `phase7-corrections-63TKEG/retry-A18P6O` reached the filtered HTTP response. Its expected empty view contradicted the pagination fixtures' inherited enabled policy. The test now gives those synthetic companies explicit disabled overrides and checks both the paginated unfiltered response and the empty enabled response before exercising the browser. The next suite result is pending.
The owner-confirmed `phase7-corrections-63TKEG/retry-lVqHK4` passed the automated gate before the visual follow-up. The reported settings notification and amendment discoverability corrections require fresh evidence. The expanded focused test covers historical notification navigation, the new notice destination, restrictions for a managed buyer on unassigned work and the separation of payment-grace snapshots from procurement permissions. Owner visual acceptance remains pending.
Stage `phase7-corrections-IEg8sL` passed typechecks, builds and fingerprints before the browser directory count failed. The fresh run now verifies both exact company routes and the Admin login password markup and clearing behavior. The manual-copy launcher is prepared and remains pending owner startup after successful build verification.
The previous visual follow-up passed on `phase7-corrections-sa8Sl8/retry-Duzgrk`. The new visual refinements require fresh evidence. The browser suite checks readable Admin capacity and policy labels, mobile overflow on the company workspace, and buyer alternatives without empty request filters when pay-later is disabled. Owner visual acceptance remains pending.
### Phase 7 owner-approved closure · 14 December 2026

The owner accepted `phase7-corrections-QzE1mt` for closure after reviewing the corrected pay-later interface. The owner reported satisfactory results overall and authorized carrying the Admin navigation and bounded credential-input observations forward. Individual visual checklist outcomes were not supplied.

The saved `phase7-coverage.json` and named logs record 15 exit-zero gates. These cover preflight, staged build preparation, native checks, typechecks, production builds and fingerprints, the Phase 7 authorization and browser suite, and the payment, quotation, company-isolation and fee regressions. All 165 current application and build-input files and all eight staged regression sources and helpers match the accepted stage byte-for-byte. Evidence for the original `phase7-authorization-WAVB9U` retries and both intermediate correction builds remains separate.

The Phase 7 evidence covers successful launch through the shared service and denied manual start over HTTP. Successful manual start through HTTP, independent production processes and live email delivery remain open verification items. Phase 10 still owns the actual clean Windows installation, extracted verification and hosting-laptop capacity checks. Phase 8 entry awaits owner confirmation of the Phase 7 commit.

### Phase 8 implementation evidence pending · 14 December 2026

Baseline commit `a5f7dfe`. Run `tests\run-phase8.cmd`. The runner records the source fingerprint and named gates. Existing Phase 7 results do not verify the changed source.

| Requirements | Prepared evidence | Status |
|---|---|---|
| R03, R06, R09–R10 / A03, A07, A13–A14 | Cutoff boundary, stored policy, historical and held records, buyer permission, Admin cancellation, retained debt and capacity release | Pending |
| R08, R10–R12 / A09, A14–A16 | Pending claim, partial cash, original allocation and TDS, mutually exclusive relief, same-token restoration, approval and transfer states, duplicate outgoing reference and concurrency | Pending |
| R11, R15 / A15–A17 | Multi-token attribution, access and activation lock, conflicting reservations, refund withdrawal and rejection, incorrect PIN and atomic completion | Pending |
| R14, R17 / A18–A19 | Scoped records and notifications, revoked vendor invitation and authorized cancellation certificate, historical/approval/receipt PDF versions, PDF inspection samples | Pending |
| R16, R19–R20 / A01, A21–A22 | Operational regression, isolated additive upgrade, Chromium workflows, credential markup, visual samples, production build and fingerprints | Pending |

Owner review is for layout, navigation and document presentation. SMTP delivery to real recipients, independent production-process stress and clean production installation remain separate evidence. The automated coverage report lists actual executed checks separately from owner visual acceptance.

The first Phase 8 attempt, `phase8-refunds-8hCtlN`, failed PDF-tool preflight because the version probe returned 99. Application gates were not reached. The replacement capability probe and all application gates await owner execution.

Owner stage `phase8-refunds-7NyjTx` passed PDF/native preflight, both typechecks, both builds and their fingerprints. P8-A failed on the first eligible cancellation at `phase8-refunds.log` line 1 because the insert had 13 placeholders for 14 columns. The named bindings and strengthened record assertion await verification. Subsequent functional checkpoints and affected regression suites were not reached.

Owner stage `phase8-refunds-1VcPeT` passed the cancellation insert and stored-field assertions. The suite reached the pay-later approval fixture and stopped on HTTP 400 for the unrecognized `approve` action. The corrected fixture sends `approved` and retains the approval and capacity-release assertions. Overall Phase 8 and the downstream regression suites remain pending.

Owner retry `phase8-refunds-1VcPeT/retry-QecDhV` passed the Phase 8, Phase 7, payment, and quotation suites with exit 0. The isolation suite passed its first three checkpoints and stopped at the browser logout navigation wait. The updated test checks the rendered sign-in page and requires HTTP 401 for the previous buyer session before switching accounts. Isolation and the fee suite remain pending.

### Phase 8 final acceptance

**Automated gate passed.** On build `NexTrade-QA/phase8-refunds-1VcPeT`, all 16 named gates passed across the original stage and matching retries. The final `retry-XyAJfj/phase8-coverage.md` records P8-A through P8-K and the downstream payment, quotation, isolation and fee regression results. Core suites first passed in `retry-QecDhV` and the final report retains matching core evidence from `retry-MXPzH8`. The exact source fingerprint is `88a957b399fd3782a6a04f11112453f69d38e7d45c7b5a1d1d7aa24edc852677`.

| Owner visual check | Result |
|---|---|
| Admin refund directory and company workspace | Passed |
| Customer cancellation and refund pages | Passed |
| Cancellation eligibility and available actions | Passed |
| Auction Passes and restored tokens | Passed |
| Navigation, spacing and page organization | Passed |
| Refund receipts and cancellation documents | Passed |
| Overall Phase 8 user experience | Passed |

The owner approved closure with 7 of 7 checks passed, zero failed, zero pending, and no observations. The Phase 8 gate used isolated SQLite data and covered logical concurrency and restart behavior. Independent production processes, actual email delivery, clean Windows installation, extracted production startup and intended-host capacity remain Phase 10 evidence. The owner confirmed checkpoint commit `337360c`.

### Phase 9A pending verification

| Gate | Evidence planned | Status |
|---|---|---|
| R16, A21 | Admin and buyer navigation, direct URLs, legacy redirects, company context and narrow viewport | Pending |
| R08–R12, A09, A13–A16 | Dashboard totals and entitlement state against the isolated ledger and credit records | Pending |
| R03, R17, A03, A19 | Scoped overview, company directory, employee actions and Admin accounting CSV | Pending |
| R15, R16, A17, A21 | Relocated settings, PIN operations, policy, profile, branding and audit history | Pending |
| R19, R20, A22 | Native tools, builds, fingerprints, financial regressions and screenshots | Pending |
| R16, A21 | Owner visual approval after automated evidence | Pending |

Owner run `phase9a-dashboards-Y2bL6x` passed all build and fingerprint checks and the dashboard HTTP/SQLite assertions. The suite remains failed pending a retry after correcting Chromium wait and selection for intentionally duplicate company names. The runner stopped before the relocated Settings and other regression suites.

Retry `retry-nMbYq6` passed the corrected company search and deep link and reached the company Settings screen. It stopped at an immediate active-link check after navigating to the first Settings section. The updated test waits for the sole active link and the expected form. The remaining suites and visual acceptance are pending.

Retry `retry-61NTSp` passed both `phase9a-dashboards` and `phase3-corrections`. `phase3-settings` is pending a retry after its exact migration assertion was updated for the current schema. The later financial regressions were not executed in this retry.

Retry `retry-KG2Crw` passed the migration, profile validation, PIN/restart and policy/contact API checkpoints. The browser reached the numeric company override and stopped at a locator that also matched its help button. The selector is now scoped to the exact numeric control. The Settings browser verdict and later financial regressions remain pending.

Retry `retry-QbTqLd` passed `phase3-settings`, `phase8-refunds`, `phase7-authorization` and `phase6-payments` and reused both earlier passes. The quotation suite stopped at the buyer mobile sidebar before the remaining browser quotation assertions. The suite now exercises the drawer and the same acceptance workflow. The quotation, isolation and fee suites and visual approval remain pending.

Retry `retry-JLupZ5` passed quotations and company isolation. The fee regression exposed missing accessible Billing state after a buyer's first fee acceptance. Buyer navigation now retains its active state while staying on the fee page. A fresh build and current acceptance evidence are pending for the frontend correction. Prior results remain associated with the earlier build.

### Phase 9A presentation verification

The earlier presentation passed all 19 named automated gates on `phase9a-dashboards-tkUpGQ`. The owner rejected its Admin, fee and buyer presentation and approved retaining the independent Settings and Billing navigation architecture. That run is baseline evidence for its original fingerprint.

| Gate | Corrected build evidence | Status |
|---|---|---|
| P9A-F / R16–R17 | Displayed amounts, filtered export, queue details, fee filters and pagination, buyer amounts and pay-later states | Pending owner run |
| P9A-G / R16 | Admin Billing, Admin Settings and buyer sidebar clearance and focus after scrolling, representative responsive layouts | Pending owner run |
| P9A-BUILD and affected regressions | Fresh isolated build, existing financial, security and Settings suites and new evidence fingerprint | Pending owner run |
| P9A-VISUAL / R16 | Owner review of the corrected dashboards, fee table and sidebar | Pending current screenshots and owner review |

Owner run `phase9a-dashboards-3SjP5G` passed the corrected dashboard, measured sidebar, Settings, refunds, authorization, payments, quotations and isolation suites and the isolated build checks. The fee regression is pending a test-only retry for the legacy summary name order. The corrected dashboard screenshots and populated review snapshot exist. The consolidated gate and owner visual approval are pending.

The owner reported all 19 gates passed on `phase9a-dashboards-3SjP5G/retry-2vLjC5`. It is the verified functional baseline for the final presentation correction. On the new source, P9A-H remains pending for full-width actions and buyer activity, coordinated rows, responsive dimensions, shared exact surface colors, and representative contrast and focus. Existing Settings and finance regressions, screenshots and owner approval remain required for the new build.

### Phase 9A final acceptance

`phase9a-dashboards-4791XP` recorded all 19 named gates at exit 0. P9A-A through P9A-H and the isolated build evidence passed. Evidence includes exact colors across all six entry points, dashboard geometry, measured sidebar scroll and focus, and the Settings, financial and company isolation regressions. The report and 31 screenshots are retained in the accepted stage. The owner approved closure with the Phase 9C items below the current acceptance boundary. The owner did not submit per-item visual results. Phase 9B awaits the owner's Git checkpoint. Phase 10 integrated and production gates remain pending.

## Phase 9B vendor experience and credential security

| Acceptance ID | Coverage authored | Evidence status |
|---|---|---|
| P9B-01, P9B-04 | Supplier Hub search and history pagination, four viewport widths, account, recovery, Admin dialog, active and secondary seats | Owner execution pending |
| P9B-02, P9B-03 | Verified address, generic recovery, Admin authority and reason, hash-only link, reissue, expiry, current credential, one concurrent reset, session and bidding-seat invalidation, notices and restart limits | Owner execution pending |
| P9B-05–12 | Existing onboarding, vendor portal, invitation, revocation, reconnect, event scoping, load and expiry regressions | Owner execution pending |
| P9B commercial continuity | Existing company isolation, fee, quotation, payment, authorization and cancellation/refund tests on the current stage | Owner execution pending |
| P9B build and visual review | Staged production builds, typechecks, native and PDF preflight, fingerprints and actual browser screenshot generation | Owner execution and visual acceptance pending |

Owner run `phase9b-vendor-QPhOKJ` passed preflight, staging, native dependency checks, both typechecks, both builds and both fingerprints. The vendor log recorded four passing API, SQLite and Socket.IO checkpoints before the Chromium test failed in Playwright page setup. The test-only context correction is awaiting an owner retry on the same build. The vendor suite, later regressions and visual review remain pending.

Retry `retry-F0SP04` passed the staged preflight and fingerprint checks and progressed beyond the original browser context failure. The restriction check expected suspension copy for a fixture with revoked approval. The browser assertion now checks the exact revocation message and HTTP 403. The full suite and later regressions await the owner retry.

Retry `retry-tz86S3` passed `phase9b-vendor` and `phase4a-vendor-navigation`. It stopped in `phase4a-vendor` when the test tried to bootstrap a second Admin after fixture funding created one. The successful suites and initial build evidence carry forward. The targeted fixture correction and later regressions await owner execution.

Retry `retry-OjDvAh` passed the Phase 4A portfolio, PDF and browser checkpoints before the cancellation assertion. The test now verifies immediate invitation and room revocation, denial of a subsequent bid and an unchanged stored bid count. Phase 4A suite completion and subsequent regressions remain pending.

Retry `retry-QfI7Gu` passed `phase4a-vendor` with the corrected cancellation assertions. The onboarding suite stopped after five passes at the old assumption that auction creation issued an operational invitation. Its updated fixture now checks denial before payment and uses the existing quotation and verified-payment routes to authorize invitation issuance. Earlier passing evidence carries forward. Onboarding and later regressions await owner execution.

Retry `retry-aobq3F` passed onboarding and the next five vendor, socket and load regressions. Atomic expiry stopped on the buyer dashboard HTTP assertion because the synthetic company lacked an agreed fee. A Windows libuv assertion followed during process exit. The fixture now meets the existing procurement access requirement and tests each route against its own just-expired auction. Atomic expiry and subsequent suites still await execution.
### Phase 9B owner correction gate

| Acceptance | Evidence |
|---|---|
| Previously accepted automated baseline | `phase9b-vendor-QPhOKJ/retry-2LmUic`. All 26 named gates across the original stage and matching retry evidence passed before the corrections. Visual acceptance pending. |
| Reported missing policy and QA continuity | Read-only evidence identifies two positive overrides in the earlier Phase 7 copy and their absent or explicit-zero counterparts in persistent manual QA. Exact previously opened Phase 9A and latest owner review runtime paths remain unverified. |
| Pay-later storage, version history, migration and restart | `phase9b-policy-persistence`. Disposable database and deterministic same-name companies. Owner execution pending. |
| Vendor Security and Pay-later layout | `phase9b-vendor` and `phase9b-policy-persistence`. Actual bounding rectangles, palette and screenshots. Owner execution and visual acceptance pending. |
| Completed finance and vendor behavior | Relevant prior suites and Phase 9A dashboard and billing settings check against the corrected build. Owner execution pending. |

Owner stage `phase9b-vendor-FMKrxk` passed both typechecks, builds and fingerprints, along with preflight and staging. The policy suite verified persisted overrides, inheritance, history and migration before the Chromium save received HTTP 403. The retry configures its actual loopback origin and retains an explicit cross-origin rejection assertion. Browser persistence, geometry and the remaining suites are pending.

Owner retry `retry-jd6rDY` closed the corrected automated gate on source `4b9aede20a5a5a11d5e2852963e797c3bc9bc66829042e7fbc92e19bcf50021d`. The policy test passed browser save, reload, restart, directory consistency and geometry. Vendor, finance, settings and affected regressions passed. The owner separately authorized restoring two manual QA policies. The restore and visual approval remain pending.

Phase 9B closure is owner-authorized with visual refinements carried into Phase 9C. The successful corrected run has 28 named zero-exit checks plus the original stage's archive and extract checks. All 180 application and build inputs match that stage. Both restored policies and their revisions are present in the persistent QA database and its post-restore backup. Comparison with the integrity-checked pre-restore backup confirms both policy changes, two audit entries and unchanged unrelated policy rows and 86 other tables. Individual visual checks were not reported. The Phase 9B Git checkpoint awaits the owner.

### Phase 9C implementation gate

| Acceptance | Authored evidence | Status |
|---|---|---|
| Customer and Admin entitlement navigation and company scope | `phase9c-consistency`, `phase6-payments`, `phase8-refunds` | Automated pass |
| Company directory, overview, shared filters, payments, fee, refund and pay-later layouts | `phase9c-consistency`, `phase9a-dashboards`, `phase9b-policy-persistence` | Automated pass. Owner carried company overview spacing into Phase 10. |
| Dedicated Admin edit, approval and financial restrictions | `phase9c-consistency`, `phase0a3-tender`, `phase0a4-commercial`, `phase7-authorization` | Automated pass. Owner confirmed Edit Auction is present for Admin and customer. |
| Historic and new commercial document references and printable output | `phase9c-consistency`, `phase5-quotations`, `phase6-payments`, `phase8-refunds` | Automated pass |
| Same-scope typed spreadsheet and CSV accounting | `phase9c-consistency`, `phase9a-dashboards` | Automated pass |
| Vendor security, bidding and isolation | Existing Phase 9B suites on the fresh stage | Automated pass |
| Effective zoom and visual quality | Measured equivalent viewports, captured screenshots and owner report | Owner approved phase closure. Individual visual results and browser-native zoom were not reported. |

Owner stage `phase9c-consistency-G1nHo7` passed all nine preflight and build checks. The first suite logged two passing functional checkpoints covering entitlement access, document references, PDFs and the accounting exports. Its concluded-auction check timed out on a partial exact-text locator. A test-only correction now validates the complete lock banner and disabled editing controls on the same build. End-to-end browser completion and subsequent regressions remain pending.

Retry `retry-KOVXO4` passed the Phase 9C end-to-end suite and pay-later policy persistence. The vendor regression failed in artifact setup with `EEXIST` before executing assertions. A runner-only change isolates the Phase 9B artifacts. The remaining pass evidence is pending, and the two completed suites retain matching source and test fingerprints.

Retry `retry-XjL6ks` passed the remaining suites through Phase 6 payments. The Phase 5 quotation check observed zero availability, no issued token rows and all-zero Phase 9C lifecycle totals after acceptance without payment. Its strict expectation now includes the new totals on the Phase 9C schema. Earlier passes carry forward, while the corrected quotation suite and subsequent regressions await owner execution.

Retry `retry-cUff8O` passed quotations, company isolation and fee agreements. The tender suite passed its migration and conversion checkpoints, then reached the existing financial launch gate with an unpaid fixture. The updated fixture tests the gate, settles the linked quotation before launch and still verifies automatic start and extension. The tender and commercial-input suites await the owner retry.

Retry `retry-8QVmHW` passed tender verification, including the authorized scheduled start and extension. The commercial-input suite's synthetic buyer was blocked at the fee prerequisite before the invalid-input checks. The fixture correction adds the required agreement and paid clock auction. The final suite awaits execution.

Owner retry `retry-ezXdlj` passed the commercial-input regression and completed the automated gate on `phase9c-consistency-G1nHo7`. The [final coverage report](NexTrade-QA/phase9c-consistency-G1nHo7/retry-ezXdlj/phase9c-coverage.md) records 31 zero-exit checks and 54 passing acceptance entries. On 15 December 2026, the owner approved Phase 9C closure and confirmed both Edit Auction actions are present. The company financial overview spacing correction and live production email delivery remain Phase 10 work.
