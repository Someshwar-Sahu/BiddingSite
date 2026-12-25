# Standard acceptance matrix

A00 automated baseline passed 25 December 2026. standard-extra-02Nb6N browser-acceptance.log confirms all 20 Chromium checkpoints and clean shutdown. Together with earlier results this completes 18/18 legacy suites and 121/121 distinct Vitest cases across runs. The five additional checks are phase0a4-schedule, phase0a4-commercial (adapted), phase0a3-tender, phase0a3-ui and phase0a3-amendments. The dated entries below preserve prior attempts. New R01–20 behavior still requires phase-specific verification.

R10 release blocker test: compare authenticated company and Admin with a signed-out valid external invite over initial HTTP state, live bid, refresh and reconnect. Require anonymous data for the external viewer and deny internal settlement PDF access. Retest wrong company, expired and revoked links. Existing observer checkpoint 11 does not prove these distinctions.

A00 · standard-extra-v7jv1e brings legacy regressions to 17/18 across runs. Security-business, extended-hardening and HTTP workflow passed. Browser acceptance stopped after checkpoint 1 at the closed company form. Focused retry pending.

A00 · standard-extra-yFTLac passed end-to-end.smoke, onboarding, release, load-property, rejoin-security, vendor-revocation, auction-expiry, realm-contract, HTTPS, legacy-snapshot and build-integrity. The staged integrity test locates the shared JSX asset used by all five pages. Pending security-business, extended-hardening, http-workflow and browser-acceptance.

A00 retry · standard-extra-lPPAam recorded 26/26 Vitest passes across three adapted files, both fingerprints passed. Combined with 95/95 in 16 unaffected files from standard-extra-g4EQhn, 121 unique tests passed across runs. This supersedes the pending retry below.

A00 additional evidence · standard-extra-g4EQhn passed commercial controls, CSV, countdown/reconnect and supplier PDF checks. Recovered Vitest 115 passed, 6 failed (121 total). Three adapted files pending focused verification. Preserve the initial result separately.

Draft · A00 partially verified by owner on 25 December 2026. NexTrade-QA/standard-core-81PQew at 95cad29 passed phase0a4-schedule, phase0a3-tender, phase0a3-ui, phase0a3-amendments, auction-event-scope-regression (10 checks), report-regression (50 checks) and report-access-regression (4 checks). Remaining baseline and owner visual acceptance pending. Historical Advanced results are reference only.

| ID | Automated coverage | Owner visual checkpoint |
|---|---|---|
| A00 | Confirm pinned clone, independent Git config, test provenance, lockfile, isolated runtime, source/build fingerprints and actual baseline counts. | Confirm separate Standard folder, synthetic records and local URL. |
| R01 | Direct activation, public approval/rejection, duplicate names, link expiry, no name-based membership or public directory disclosure. | Create company, activate and reach dashboard. Review a matching registration. |
| R02 | Two same-name organizations, two employees, reassignment, disabled accounts, stale sessions, direct URL, PDF and socket denial. | View as colleague, try editing, reassign and verify authority changes. |
| R03 | Recipient isolation across mail/socket/API, per-user read and dismissal, double click, retries, failure and restart. | Open bell, read one, refresh, compare second employee and other company. |
| R04 | Tender and direct creation, amendment history, stale approval rejection, schedule preservation, CSV atomic validation. | Submit unchanged and revised tenders and compare approved IST times. |
| R05 | Last-second edit, simultaneous start, missed schedule, existing bids, live zero-bid and terminal locks. | Request late amendment, reschedule missed start and check same reference. |
| R06 | Connected vendor updates, removed invite denial, other supplier isolation, confidential reserve redaction and mail retry. | Change quantity and time with waiting room open. |
| R07 | Zero, one and multiple vendors, late joins, restart, expiry race, extension cap and server clock. | Confirm scheduled, live, extended and terminal timer presentation. |
| R07 recovery | Simulate restart before start, downtime across start and full window, ordinary tick delay, live restart with zero bids and with committed bids, and restart after expiry. Verify no missed event silently starts or closes, no duplicate bid or notice, no expired live auction reopens. Separately simulate one disconnected vendor and loss of public access with the server running. | Confirm rescheduling keeps the original ID, reconnect restores the correct seat, bids and time. Check host interruption handling against D11 once decided. |
| R08 | KYC, OTP capture, PIN recovery, invitation scope, seat takeover denial, reconnect, revocation and vendor history. | Enter from invitation, reconnect and open prior participation. |
| R09 | Both modes, decrement, ties, concurrent bids, frozen rules, HTTP/socket/error payload and reconnect privacy. | Compare two supplier screens before and after outbidding. |
| R10 | Own-company versus foreign session with valid key, signed-out valid/expired/revoked links, role switches and anonymous payloads. | Compare Admin, buyer and external observer side by side. |
| R11 | Waiting-only, late, disconnected, inactive, never joined, restart and duplicate intervals. Missing historical evidence stays unknown. | Compare live presence with Admin history and export after close. |
| R12 | End/cancel races, reason, bids retained, no winner on cancellation, vendor cancellation evidence, no repeat notices. | End one auction and cancel another during bidding. |
| R13 | New IDs and credentials, original link, no copied activity, duplicate retries, removed vendors, fresh schedule. | Re-auction a cancellation and duplicate recurring procurement. |
| R14 | Multi-lot reserve above/equal/below L1, no bids, invalid values, privacy and correct per-lot labels. | Verify above-reserve L1 remains visible without implying purchase. |
| R15 | Automatic close and manual end, PDF write failure/retry, scoped downloads and email, private notes and attendance excluded. | Open report from notification and inspect settlement and supplier PDFs. |
| R16 | Combined filters, pagination, cross-role denial, Excel formula safety, totals across pages and empty results. | Filter by company/month and compare export with register. |
| R17 | Blank/zero, decimal precision, partial/full amounts, corrections, concurrent saves, private data and immutable history. | Record unsuccessful, unpaid, partial and paid cases and inspect totals. |
| R18 | No financial dependency on onboarding, invitation, start, bid, report or next auction even with unpaid records. | Run a second auction while first is unpaid. |
| R19 | Narrow viewports, keyboard, IST boundaries, editable decimals, errors, relevant legal version and help links. | Walk each portal on desktop and phone. |
| R20 | Clean extraction, native modules, first Admin, origins, duplicate launcher, abrupt close, occupied port, stale owner, backup/restore and rollback. | Owner verifies separate paths and controlled host startup, status, stop and recovery. |

For each result record date, source/lockfile/build identifier, test version, CMD, exit, pass/fail/blocked counts, evidence location and manual sign-off. Never include private configuration or live links. Invalidate evidence affected by later edits.
