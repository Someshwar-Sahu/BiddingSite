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
