# NexTrade production release handoff

## 1. Current acceptance

The owner accepted the revised Customer and Vendor Terms, Privacy Policy and document presentation. The full technical gate (`NexTrade-QA/phase10-technical-udvTyO/retry-xMKOk2`) passed 37 named checks and 62 mapped acceptance entries. The legal gate (`NexTrade-QA/phase10-legal-ERFTy7/retry-wTMg2s`) passed 18 checks. The final focused release gate (`NexTrade-QA/phase10-release-uEeoae`) passed 13 checks, seven mapped acceptance entries and 121/121 Vitest tests across 19 files. `NexTrade-QA/release-extracted-evidence-VaWG6G/extracted-verification.json` records successful runtime verification of the packaged ZIP. The final release source fingerprint is `1b456fddc4d7c4045194c42170f65191f96c67a1a5a30438ae7cf902dbc83ae3`. All 2,795 extracted manifest files and both ZIP hashes matched during read-only cleanup inspection. External deployment and commercial publication remain conditional.

## 2. Focused verification and packaging on the development PC

The existing release passed these gates and is preserved. For an intentional future source change, run these commands in Windows CMD in order, after securely retaining the existing ZIPs and release record in a separate archive. The current packager refuses to overwrite them. Each command must succeed before the next.

```cmd
cd /d "E:\Projects\BiddingSite" && call tests\run-phase10-release.cmd
```

Expected `PHASE_10_RELEASE_FOCUSED_PASSED`. This validates the changed label, operational scripts, clean synthetic initialization, migration, backup/restore, local controlled SMTP capture, HTTPS regression and Vitest. Previously verified unaffected suites are preserved.

```cmd
cd /d "E:\Projects\BiddingSite" && call package-nextrade.cmd
```

Expected `PRODUCTION_RELEASE_CREATED`. The packager automatically selects the passing current-source stage, checks build fingerprints, copies the locked production dependency graph, checks native modules, creates and extracts the archive, and verifies the extracted hashes. Outputs:

- `E:\Projects\BiddingSite\NexTrade-QA\NexTrade_Billing_Production_Release.zip`
- `E:\Projects\BiddingSite\NexTrade-QA\NexTrade_Host_Capacity_Tools.zip` (separate synthetic tools, never deploy into the production installation)
- `E:\Projects\BiddingSite\NexTrade-QA\production-release-record.json` (actual stage, evidence, checksums and file counts)

Verified SHA-256 values:

| Archive | SHA-256 |
|---|---|
| Production release | `9fdcda8686b343ca7ff4b82df5681ae6a9e11af0b082754ab1a23752b0da93d1` |
| Host capacity tools | `3f444914ce71e698d99402f3d4f0f80af6e8c96706c6d96ab234700e8ebc367f` |

The currently verified production extraction is `E:\Projects\NexTrade\Production`. To verify its manifest and native runtime without regenerating the archive:

```cmd
cd /d "E:\Projects\NexTrade\Production" && call verify-nextrade.cmd
```

The production ZIP contains compiled backend, migrations, built frontend/assets, required production modules and their original licence files, manifests, runtime helpers, CMD launchers, `.env.example`, and `START-HERE.txt`. No project development source, tests, QA, synthetic databases, logs, credentials, Git, IDE files or browser downloads are included. The original development project and QA databases are retained.

```cmd
cd /d "E:\Projects\BiddingSite" && call tests\verify-production-release.cmd
```

Expected `PRODUCTION_EXTRACTED_VERIFICATION_PASSED`. This exercises the actual ZIP in separate extracted installations, without a dependency junction to the development workspace. The runner prints `release-extracted-evidence-*` with its logs, screenshots, generated PDFs and verification JSON. The stage uses disposable databases, including an earlier synthetic database for migration. Do not run again if the required evidence passes on the same archive.

## 3. Secure transfer to the Windows hosting PC

Use Windows x64 with Node.js **24.12.0**, npm **11.21.3**. Both SQLite and Sharp use compatible Windows x64 native libraries in the archive. The Node ABI is checked. Install Ngrok separately on the hosting PC and authenticate it privately. Confirm the reserved public endpoint belongs to your Ngrok account.

Use a private encrypted removable drive, for example `X:`. Substitute the actual encrypted drive letter. Run on the development PC:

```cmd
mkdir "X:\NexTradeTransfer"
copy /-Y "E:\Projects\BiddingSite\NexTrade-QA\NexTrade_Billing_Production_Release.zip" "X:\NexTradeTransfer\NexTrade_Billing_Production_Release.zip"
copy /-Y "E:\Projects\BiddingSite\NexTrade-QA\NexTrade_Host_Capacity_Tools.zip" "X:\NexTradeTransfer\NexTrade_Host_Capacity_Tools.zip"
certutil -hashfile "X:\NexTradeTransfer\NexTrade_Billing_Production_Release.zip" SHA256
certutil -hashfile "X:\NexTradeTransfer\NexTrade_Host_Capacity_Tools.zip" SHA256
```

Compare both hashes to the packaging output. After privately confirming that the chosen development `.env` is the intended production configuration, copy it separately:

```cmd
copy /-Y "E:\Projects\BiddingSite\.env" "X:\NexTradeTransfer\.env"
```

Never put that file in the general ZIP, email it or paste its contents. Keep the encrypted drive under your control.

On the hosting PC, use a new, unused installation directory:

```cmd
node -v
npm.cmd -v
node -p "process.platform+' '+process.arch"
ngrok version
mkdir "%USERPROFILE%\NexTrade" && tar -xf "X:\NexTradeTransfer\NexTrade_Billing_Production_Release.zip" -C "%USERPROFILE%\NexTrade"
cd /d "%USERPROFILE%\NexTrade" && call verify-nextrade.cmd
copy /-Y "X:\NexTradeTransfer\.env" ".env"
icacls ".env" /inheritance:r /grant:r "%USERDOMAIN%\%USERNAME%:(F)"
notepad .env
```

Privately confirm the actual configured `PORT`, `APP_BASE_URL` (reserved HTTPS hostname), `NEXTRADE_TUNNEL=on`, `DATABASE_PATH`, SMTP settings, and optionally `NGROK_EXE`. When relocating a relative database path it is resolved from the new installation. Use a new production path; never point it at `NexTrade-QA`. No hardcoded 3017 is used by the production launcher. That port belongs to the manual QA launcher. The application uses the same configured public origin for invitation and payment links. Actual remote reachability and delivery must be tested below.

## 4. Choose one database path

### A. Clean deployment

Use a new database filename, for example `DATABASE_PATH=./auction.db`, in the private `.env`. Confirm it does not exist. Set the one-time bootstrap Admin credentials privately, or set `NEXTRADE_TUNNEL=off`, initialize via the local Admin setup page, stop, then enable the tunnel. Remove one-time credentials after setup. The first startup initializes schema and migrations. No QA fixtures are imported.

### B. Migrate an existing production installation

Stop the existing managed installation gracefully and generate a backup with the current backup helper. From its own directory run:

```cmd
call stop-nextrade.cmd
call backup-nextrade.cmd
```

The backup prints its directory and contains `backup.json`, verified standalone SQLite data and associated report PDFs. Keep the original installation and backup intact. Use a fresh verified backup with the current hashed format. If the old installation predates the current helper, perform this step with the updated launcher configured to that actual production database and document directory. Confirm paths before proceeding. Do not transfer an actively written SQLite file or its WAL separately.

In CMD on the source PC:

```cmd
set /p "NEXTRADE_BACKUP=Paste the printed verified backup directory: "
mkdir "X:\NexTradeTransfer\production-backup" && robocopy "%NEXTRADE_BACKUP%" "X:\NexTradeTransfer\production-backup" /E /XJ /R:1 /W:1
```

Robocopy exit codes 0–7 are normal. Verify its summary and abort on errors. On the hosting PC, configure `.env` with an unused production database path in an existing writable directory, and restore:

```cmd
cd /d "%USERPROFILE%\NexTrade" && call restore-nextrade.cmd "X:\NexTradeTransfer\production-backup"
```

The restore validates the manifest hashes, SQLite integrity and destination emptiness. It copies only verified records and PDF paths. The first startup applies additive migrations. The original backup, database and financial history remain available for rollback. Before commercial use, verify expected companies, accounts, balances, entitlements and document downloads. Do not run two production instances against the same records.

## 5. Normal managed operation

From the hosting PC:

```cmd
cd /d "%USERPROFILE%\NexTrade" && call start-nextrade.cmd
```

Keep that window open. It checks the package and native dependencies, runs the built backend and frontend together, opens Ngrok when enabled, waits for local/public readiness and prints the actual URLs. Use another CMD only for operational controls:

```cmd
cd /d "%USERPROFILE%\NexTrade" && call status-nextrade.cmd
cd /d "%USERPROFILE%\NexTrade" && call backup-nextrade.cmd
cd /d "%USERPROFILE%\NexTrade" && call stop-nextrade.cmd
```

These commands target that installation only. The backup prints its verified location. Stop and restart once and confirm existing records persist. For actual public connectivity, use the printed HTTPS public address on a separate device and confirm the Admin, Customer and Vendor login pages and current logo/assets load.

## 6. Controlled Gmail and public Ngrok rehearsal

Use a separate fresh extraction named `%USERPROFILE%\NexTrade-Rehearsal`, its own synthetic database, `PORT=3018`, reserved HTTPS address, and privately configured Gmail SMTP credentials. Do not share the reserved URL with customers. Stop any other tunnel using that reserved hostname first. Use your controlled recipient addresses only.

```cmd
mkdir "%USERPROFILE%\NexTrade-Rehearsal" && tar -xf "X:\NexTradeTransfer\NexTrade_Billing_Production_Release.zip" -C "%USERPROFILE%\NexTrade-Rehearsal"
cd /d "%USERPROFILE%\NexTrade-Rehearsal" && call verify-nextrade.cmd
copy /-Y .env.example .env
notepad .env
```

Set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, the actual Gmail sending account and its app password privately, `EMAIL_FROM` to the authorized sender, and keep alternate `RESEND_API_KEY` blank. Set `DATABASE_PATH=./rehearsal.sqlite`, `PORT=3018`, the controlled reserved HTTPS `APP_BASE_URL`, `NEXTRADE_TUNNEL=on`, and one-time synthetic Admin bootstrap credentials. Then:

```cmd
cd /d "%USERPROFILE%\NexTrade-Rehearsal" && call start-nextrade.cmd
```

1. Check the displayed local and public URLs and run `call status-nextrade.cmd` in a second CMD in that directory.
2. Login as the rehearsal Admin, create a synthetic client using a controlled inbox and check for actual activation mail. Verify the message's HTTPS host matches the configured origin and the invitation opens the expected customer setup. Activate the synthetic buyer.
3. Create or invite a synthetic vendor using another controlled address; check onboarding, OTP where applicable, and vendor PIN recovery emails. Check payment/finance links through a synthetic accepted quote where applicable. Record receipt time, link host and result only, never the token or password.
4. Test from another network/device through the displayed HTTPS URL. Verify status reports the intended endpoint. Stop, backup, restart and confirm the synthetic data survives.

Use `call stop-nextrade.cmd` to end the rehearsal. Actual Gmail and Ngrok evidence remains required even when offline SMTP and isolated managed launch tests pass.

## 7. Clean dependency fallback and dependency review

If the copied native modules fail on the target PC, extract the original ZIP into a separate unused directory and verify the archive first. Match Node and npm versions. From that isolated extraction:

```cmd
npm.cmd ci --omit=dev --include=optional
call verify-nextrade.cmd --runtime-only
```

If npm encounters a native source-build/lifecycle tooling error, the previously used Windows prebuild fallback is:

```cmd
npm.cmd ci --omit=dev --include=optional --ignore-scripts
call verify-nextrade.cmd --runtime-only
```

This requires actual successful native probes and startup; it does not substitute the original ZIP hash. Keep the original verified extraction. Perform the production dependency review in the isolated extraction:

```cmd
npm.cmd audit --omit=dev --json > "%USERPROFILE%\NexTrade-dependency-audit.json"
```

Record exit status and findings for review. No source build is needed for the production ZIP.

## 8. Actual i3 hosting-laptop capacity

On the intended Windows host, in a separate empty directory from the live installation:

```cmd
mkdir "%USERPROFILE%\NexTrade-Capacity" && tar -xf "X:\NexTradeTransfer\NexTrade_Billing_Production_Release.zip" -C "%USERPROFILE%\NexTrade-Capacity"
cd /d "%USERPROFILE%\NexTrade-Capacity" && call verify-nextrade.cmd && tar -xf "X:\NexTradeTransfer\NexTrade_Host_Capacity_Tools.zip" -C "%USERPROFILE%\NexTrade-Capacity" && node tests\phase10-capacity.mjs
```

Expected `PHASE_10_CAPACITY_VERIFIED` and a printed `capacity.json` path containing CPU, RAM, latency, persisted bids and disconnect evidence. Four auctions, 12 vendor rooms, 240 valid and 240 rejected bids over 120 seconds exercise the actual host. The localhost fixture creates a disposable database and does not require `.env`. This is a bounded measured capacity scenario; real hosting/network capacity is established only by the actual output.

## 9. Repository organization and final checkpoint

The owner authorized archival of historical specifications, implementation records, superseded QA stages and obsolete installation copies. The protected archive is `E:\Projects\NexTrade\Archive\20261219-220438`, with `archive-manifest.json` recording original locations, verified copies, recorded dependency junctions and reasons. Active build and verification dependencies, the previous full legal/technical evidence, final build, production ZIPs and extracted runtime, and all existing persistent database locations remain available. Restore an archived historical stage to its original relative location before retrying its historical tests. The archived older packaging helper has been superseded by `package-nextrade.cmd` and `tests\verify-production-release.cmd`. The current build inputs and application code were retained.

Applicable clean-install/dependency/host checks and actual Gmail/Ngrok evidence remain pending unless separately recorded by the owner. The public legal documents remain drafts until identity/address/contact information, Indian legal and accounting review, tax/TDS, privacy, retention and other outstanding publication requirements are approved. The [legal reference](docs/LEGAL_REFERENCE_AND_COMPLIANCE.md), [legal owner decisions](docs/LEGAL_OWNER_DECISIONS.md), [privacy operations](docs/PRIVACY_OPERATIONS.md), [data inventory](docs/LEGAL_DATA_INVENTORY.md) and [versioned drafting record](docs/TERMS_DRAFT.md) retain the applicable unresolved disclosures, consent, grievance, incident management, provider, bank and retention matters. Technical verification alone does not establish commercial readiness.

Then run these selective Git commands in the development checkout. Generated archives, tests/QA evidence under the existing ignore policy, and private settings remain local.

```cmd
cd /d "E:\Projects\BiddingSite"
git status --short --branch
git add -- src client scripts .env.example .gitignore README.md PRODUCTION_RELEASE_HANDOFF.md docs/WINDOWS_INSTALL.md docs/LEGAL_DATA_INVENTORY.md docs/LEGAL_OWNER_DECISIONS.md docs/LEGAL_REFERENCE_AND_COMPLIANCE.md docs/PRIVACY_OPERATIONS.md docs/PRIVACY_PROCESSING_NOTICE_DRAFT.md docs/TERMS_DRAFT.md
git add -u -- ACCEPTANCE_MATRIX.md DECISION_LOG.md IMPLEMENTATION_PLAN.md IMPLEMENTATION_PROGRESS.md PHASE_0A_CORRECTIONS.md PHASE_0_COMPATIBILITY.md PROJECT_PLAN.md QUOTATION_DESIGN_SPEC.md REQUIREMENTS_FINAL.md RUN_ON_WINDOWS_AND_NGROK.md TERMS_DRAFT.md
git add -- start-nextrade.cmd stop-nextrade.cmd status-nextrade.cmd backup-nextrade.cmd restore-nextrade.cmd verify-nextrade.cmd package-nextrade.cmd
git diff --cached --check && git diff --cached --stat && git diff --cached --name-only
```

Review the staged list, confirm there are no unrelated changes or private files, and only then commit:

```cmd
git commit -m "Complete Phase 10 NexTrade billing and verified deployment preparation" && git log -1 --oneline && git status --short --branch
```

No automatic push, merge or deployment.
