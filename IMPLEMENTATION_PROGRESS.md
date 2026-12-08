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
