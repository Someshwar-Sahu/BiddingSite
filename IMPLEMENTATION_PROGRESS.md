# Billing progress · 8 December 2026

Phase 0 draft. Read both v2 files. Reviewed current root source, inventoried gates and identified changes to launch, scope, notification delivery and durable financial history. Verified the retained ZIP hash against R00. Owner supplied root commit/status. Historical ZIP evidence is preserved.

Owner baseline run on Windows x64, Node 24.12.0 and npm 11.6.2, completed on 8 December IST with exit 1. Backend/frontend typechecks and backend build passed. The production frontend build failed resolving `tailwindcss`, before suites or manual startup. The staged dependency junction pointed to root modules, where Tailwind and Playwright were absent. Candidate modules contain both and the staged, candidate and root lockfiles share SHA-256 `5bce20d2fbd0df77bcaaf5f878ec2dda979c7869138664d2af970bf23af92c49`. Retarget only the disposable junction and rerun. Original evidence lives in `NexTrade-QA/billing-phase0-baseline/baseline.log` and `qa-results/execution.json` within that directory until archived before retry.

Owner retry with candidate dependencies passed both typechecks, both fresh builds, 121 Vitest tests and 17 of 18 MJS suites. Browser failed after checkpoint 9 on the reloaded editor delivery field. The staged test used placeholder visibility before asynchronous hydration. The staged copy now asserts all saved values directly in SQLite before reload and waits for the restored supplier row before asserting the reloaded values. Original archive and tests remain intact. This synchronization hypothesis awaits the focused owner browser rerun. Retry evidence SHA-256 `8deafe0075453749a6caef9c1b84538a0e0d5721986a2f618f3c15ed0fd22c6d`.

Files added are PHASE_0_COMPATIBILITY.md, REQUIREMENTS_FINAL.md, DECISION_LOG.md, IMPLEMENTATION_PLAN.md, IMPLEMENTATION_PROGRESS.md, ACCEPTANCE_MATRIX.md and TERMS_DRAFT.md. No application source changed.

The owner then rebuilt the client and ran the complete browser acceptance file in isolation. All 20 checkpoints passed, including the persisted editor fields, cancellation and live bidding through restart. The two builds, typechecks, 121 Vitest tests and other 17 MJS suites were already green on the same application source and dependencies. The only intervening change was in the staged browser test. Preserve that staged test when recovering the regression suite for later phases. Evidence is in `NexTrade-QA/billing-phase0-baseline/browser-build.log` and `browser-focused.log`.

The owner supplied manual walkthrough findings, approved the Phase 0A scope, and authorized implementation of 0A.1 only. Phase 1 requires explicit approval.

## Phase 0 manual follow-up

Owner supplied P0-01–P0-09 and finalized billing authority, external observer credential behavior, missed tender starts and current-membership validation. The reported tenant disclosure and early launch remain unverified. Owner created `feature/billing-system`. 0A.1 application changes and focused acceptance tests are ready for owner verification. Run `tests\run-phase0a1.cmd` from the root. It prints the isolated stage and the exit code for each check. No new build or test has run. No other checkpoint has started.

Owner verification supersedes the pending execution above. All nine checks exited 0 in `NexTrade-QA/phase0a1-6675-14443`. The owner confirmed separate same-name organizations, separate sessions, tenant-scoped tender and auction notices, owner/Admin observer access, denial without a credential, switching and cross-tab logout. The original Student disclosure did not recur. Root cause of the original observation remains unknown. External-link manual checks were unavailable in that walkthrough.

Owner executed the targeted frontend verification for OBS-01 and UI-01. Both browser journeys passed and the runner printed `UI_FOLLOWUP_PASSED`. Evidence is `NexTrade-QA/phase0a1-ui-4862-12854/ui-followup.log`. Manual acceptance is pending. UI-02 is deferred to 0A.4.

The prior manual launch used `DATABASE_PATH=:memory:`. The selected entrypoint passes that value directly to SQLite. Inspection found no database or SQLite sidecars in the previous evidence directory. Ignore its generated report PDFs for database recovery. QA-only scripts `tests/manual-qa.cmd` and `tests/manual-qa.mjs` are ready for owner-run setup and startup. They use a separate marked `NexTrade-QA/manual-testing/manual.sqlite` and verify explicit checkpoint build fingerprints. They back up the database using SQLite before starting a selected build. No setup, seed, migration or server execution has taken place for this environment.

## 0A.1 closed · owner accepted

Final owner acceptance recorded after 9/9 automated checkpoint checks, the successful OBS-01/UI-01 browser follow-up and 20/20 final manual checks. Manual checks covered the persistent environment, external sharing, individual and bulk notification read state, and restart persistence. Earlier dashboard, tender, notification, observer and account-switching isolation checks also passed. The original disclosure remained unreproduced and its original cause is unknown.

Persistent fixture setup and restart are verified. Reuse `NexTrade-QA/manual-testing/manual.sqlite` and the same local credentials for 0A.2. Do not rerun setup. Preserve a SQLite backup before startup with any schema change.

Next gate is the owner-run 0A.1 commit on `feature/billing-system`. Checkout still points to `3470ebf` before the checkpoint commit. 0A.2 is authorized immediately after owner confirmation of that commit. No 0A.2 application edits have started.

## 0A.2 implementation awaiting owner verification

Owner confirmed 0A.1 commit `032b9d0`. Implemented public buyer registration and Admin-only intake, distinct company creation and advisory warnings, explicit employee linking, transactional decisions, activation and compatible migration. New linked employees can read their company records and manage their own tender. Existing company/team management remains available under its established rules. No billing, 0A.3 approval semantics or 0A.4 UI changes.

`tests\run-phase0a2.cmd` defines the checkpoint suite. Continue verification in the existing isolated stage `NexTrade-QA/phase0a2-19468-31425` using the recorded registration retry and the remaining checks below. Await owner verification before staging the checkpoint.

Owner attempt `NexTrade-QA/phase0a2-26611-15251` passed backend typechecking. Frontend stopped with TS2349 in RegistrationManager.tsx. The employee form converted FormData to an object, then tried to call FormData.has on that object. The fix keeps the FormData and uses get/has. The following attempt passed both typechecks.

Owner attempt `NexTrade-QA/phase0a2-19468-31425` passed backend and frontend typechecks and the full build (exit 0 each). The original `phase0a2-registration.log` records the migration, HTTP and SQLite checkpoint passes and the Chromium timeout at `phase0a2-registration.mjs:186`. Playwright's exact label lookup included the option text nested inside the `Action` label. `RegistrationManager.tsx` now explicitly pairs separate labels with the action and shared company selects. The suite and assertions are unchanged.

Owner reported `REGISTRATION_RETRY_PASSED` in the same stage. `registration-retry-build.log` confirms backend fingerprint verification and a fresh source-verified frontend build. `registration-retry.log` records all five checkpoints, including the completed Chromium public application, private review, deliberate company selection, account activation and direct employee creation journey. Reuse these results and the previous successful backend typecheck.

The owner's remaining-check attempt on 8 December 2026 reached the corrected frontend typecheck at 21:02:34 IST. Its log is empty and the conditional chain advanced, confirming exit 0. The isolation log at 21:02:38 IST contains only the CMD error `' ' is not recognized as an internal or external command`. The inline continuation failed before the isolation test ran. No assertion executed, and the onboarding, HTTPS and browser logs are absent. Earlier successful evidence remains valid.

On 8 December 2026 the owner ran `tests\run-phase0a2-remaining.cmd` against `NexTrade-QA/phase0a2-19468-31425`. Isolation, onboarding, HTTPS and browser acceptance each exited 0 (`PHASE_0A2_REMAINING_PASSED`). The four `*-retry.log` files confirm 4 isolation checkpoints, 33 onboarding checks, 4 HTTPS checks and 20 browser checkpoints. With the earlier build, typechecks and registration evidence, all required 0A.2 automated checks have passed.

The owner started manual acceptance on that stage with `tests\manual-qa.cmd start`. The launcher backs up the existing fixture before startup and reuses its synthetic accounts and records. The follow-up below records why this stage did not receive owner approval.

## 0A.2 owner manual corrections

Owner withheld manual approval after reporting UI and workflow limitations. Only 18 of 22 considered checks were possible, with no pass count established. Keep `phase0a2-19468-31425` as original evidence. Read-only inspection of the marked synthetic database found zero registration rows. The original duplicate-safe receipt was issued for insertion and for several no-insertion cases. The submitted address and runtime for the observation are unconfirmed. No manual database migration or modification was performed for this investigation.

Implemented the revised directory, registration review, searchable company picker, applicant signup and scoped verification/status authentication, and Admin employee lifecycle. Additive schema retains legacy request records and records lifecycle events. Pending legacy requests use the previous secure delivery and activation path. Outstanding and unattributed work blocks normal deactivation where responsibility cannot be transferred safely in the current schema. Emergency deactivation preserves work and revokes access. Phase 2 retains assignment and reassignment integration.

Owner runs `tests\run-phase0a2-manual-corrections.cmd` from the repository. It builds a fresh isolated stage and verifies the earlier 0A.2 migration, revised registration/lifecycle, buyer isolation, vendor onboarding, HTTPS and browser regressions. A targeted retry on identical source takes `retry "absolute stage path" check-name`. All execution evidence on revised source is pending. Wait for automated results before starting the manual fixture with the updated build. The checkpoint commit and 0A.3 remain paused.

Owner run `phase0a2-manual-corrections-9s5toh` passed staging and backend typecheck. Frontend typecheck failed with TS2550 in `CompanyEmployees.tsx` and `RegistrationManager.tsx` because the display formatting used `String.replaceAll`, which is outside the configured ES2020 library. Both now use a global regex replacement. TypeScript configuration and application logic are unchanged. Resume from the frontend typecheck with the existing stage, preserve the original logs, then run both production builds and the pending suites. No manual database work was performed.

Owner resume at `phase0a2-manual-corrections-9s5toh/retry-LK0Yjj` passed the corrected frontend typecheck, both production builds and both source/build fingerprints. Registration exited 1 before executing any tests. `phase0a2-registration.log` records a JavaScript parse error at line 73 where the HTTP helper declared a response `cookie` variable that shadowed its parameter binding. The test helper now uses `receivedCookie` for the response and retains the caller cookie and all assertions. Retry from `phase0a2-registration` with the same verified build, then run the remaining suites. The manual database remains untouched.

### 9 December 2026 final manual refinements

Owner confirmed `PHASE_0A2_MANUAL_CORRECTIONS_AUTOMATED_PASSED`. Verified stage `NexTrade-QA/phase0a2-manual-corrections-9s5toh` retained the successful typechecks and builds. `retry-cXWxK9` confirms both fingerprints, 6 registration checkpoints, 4 isolation checkpoints, 33 onboarding checks, 4 HTTPS checks and 20 browser checkpoints. The owner accepted the selector's information presentation and observed the approved-pending-verification restriction. Owner acceptance remains open.

Read-only inspection confirmed `NTA-QA-SHARING` was scheduled, with no recorded tender author, four active employees and one unmanaged active buyer authorized to handle unassigned work. The previous query included the same auction for every employee. The revised directory shows it once at company level and counts only attributed open work per employee. Normal deactivation checks for individual open work and loss of the last eligible company buyer when unassigned work exists. Emergency revocation retains company and procurement records. No schema change or historical reassignment was made.

The shared selector now uses an anchored overlay and the directory uses compact desktop rows, responsive mobile cards and expandable account details. Targeted tests cover the deactivation distinctions, account access and selector behavior. Owner runs `tests\run-phase0a2-manual-corrections.cmd refinement`. It stages a fresh build and runs registration/lifecycle, 0A.1 isolation and browser acceptance. The earlier onboarding and HTTPS evidence is retained for the unaffected behavior. New execution and manual tests are pending. The historical missing-registration cause remains unconfirmed. Keep the persistent manual database untouched until automated verification succeeds.

Owner stage `phase0a2-manual-corrections-5eGt8t` passed archive, extraction, both typechecks, both builds and both fingerprints. Registration passed its first five checkpoints, including employee work protection and access changes, before a Chromium assertion failed at line 361. The test measured the inner listbox, which starts at x=51 inside the fixed popup's 1 px border. The input starts at x=50, where the popup is anchored. The test now measures the popup itself, preserves strict alignment and viewport containment, and also checks fixed positioning and equal width. Application source is unchanged. Retry registration on the same build, then run isolation and browser acceptance.

### 0A.2 final UI polish

Owner stage `phase0a2-manual-corrections-8f7aS4` passed staging, both typechecks, production builds and fingerprints, registration and lifecycle (6 logged checkpoints), isolation (4) and browser acceptance (20). The owner observed the separated company work and the emergency deactivation preserving its scheduled auction. Final owner acceptance is pending.

Employee rows and headers now share fixed desktop column tracks, with the expanded account panel outside the row grid. Account details group access status, individual work, activity and management actions. Individual and company work show counts with collapsible, scrollable detail. Account Activity shows the latest three entries and total, with a 10-entry paginated modal and readable actions, actor names when available, local timestamps and reasons. The Admin-authorized retrieval adds a page endpoint and limits the existing detail response. No audit writes, eligibility logic or schema were changed. The persistent QA database was untouched.

Run `tests\run-phase0a2-manual-corrections.cmd polish`. It builds a fresh isolated stage, verifies both typechecks and fingerprints and runs only `phase0a2-ui-polish`. Earlier passing evidence remains available. Await owner execution before using the persistent QA launcher on the new build, then obtain explicit manual acceptance before the Git checkpoint. 0A.3 remains pending.

### 0A.2 closed · verified and owner-approved

The owner reported `PHASE_0A2_UI_POLISH_AUTOMATED_PASSED` at `NexTrade-QA/phase0a2-manual-corrections-MTbJhC`. Archive, extraction, both typechecks, both production builds, both fingerprints and the focused UI polish suite exited 0. The focused log records three passing checkpoints, and the current application files and focused test match that stage byte-for-byte. Earlier automated evidence and documented corrections are retained.

Final owner manual acceptance was 8/8 with no failures, blocked or pending checks, or observations. See the acceptance matrix for the exact checklist. The original missing-registration observation remains historically unconfirmed. The revised registration workflow subsequently passed automated verification.

The owner must commit the reviewed 0A.2 files on `feature/billing-system`. Existing local test sources, fixtures and evidence remain recoverable under the existing ignore policy. The commit hash is pending. Start 0A.3 application work only after the owner confirms that this commit succeeded. No push or merge was performed.
