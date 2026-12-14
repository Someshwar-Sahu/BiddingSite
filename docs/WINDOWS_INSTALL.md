# Windows installation and verification

The tested configuration is Windows x64, Node 24.12.0 and npm 11.21.3. Open PowerShell in a fresh extraction containing package.json. Verify the versions before installation.

```powershell
node -v
npm -v
npm ci --include=dev --include=optional
npm run build:all
node scripts/ensure-client-build.mjs --force
```

The lockfile includes platform-specific optional packages. The pinned npm version applies the project's dependency lifecycle policy and the SQLite binding uses its published prebuild. An older npm attempted a source build on the test host and required Visual C++ tooling.

Phase 3 added the pinned Sharp image processor. Its owner-run QA check loaded the SQLite and Sharp Windows x64 prebuilds, queried an in-memory SQLite database and encoded and decoded a PNG. A command-scoped installation retry with lifecycle scripts disabled succeeded in the existing QA environment after the SQLite source-build attempt. Phase 10 must verify the committed lockfile on a separate clean Windows x64 installation and on the intended production OS and runtime. Verify both native modules and start the extracted production build with its own dependencies. Record the working installation and recovery commands. Preserve the npm lifecycle policy in normal installations.

Run QA with the pinned Playwright Chromium installed and OpenSSL, pdfinfo and pdftotext on PATH. A separate browser cache can be selected with PLAYWRIGHT_BROWSERS_PATH. The tests generate local SMTP certificates and use disposable SQLite databases.

```powershell
npx playwright install chromium
npm run qa:all
```

For a production-only installation of an already built archive, use a separate clean directory.

```powershell
npm ci --omit=dev --include=optional
npm run prestart
```

Use .env.example to prepare environment settings for that installation. Set DATABASE_PATH and APP_BASE_URL for the deployment. Reports are generated under the process working directory in storage/reports and data/reports. Each new report is stored under a directory derived from its database identifiers. Download names stay the same. Preserve both report trees and use the SQLite backup procedure in FINAL_QA_REPORT.md before any release switch. Start an authorized installation with npm start.
### Phase 7 correction and visual review

Run `cd /d "E:\Projects\BiddingSite" && call tests\run-phase7-corrections.cmd` in Windows CMD. Keep the existing pinned dependencies and Chromium cache for this focused run. After the success marker, use `call tests\phase7-review.cmd "<build directory>" "<passing evidence directory>"`. The review server listens on port 3017 and uses a copy of the generated synthetic SQLite snapshot. See `visual-review\SCENARIOS.md` for sign-ins and `ui-samples\INDEX.md` for captured screens in the evidence directory. The Phase 10 clean installation and actual host capacity checks remain separate.
Append `manual-copy` to the Phase 7 review command to use the usual saved QA accounts and records. The launcher backs up the dedicated manual QA SQLite database through a read-only connection and runs against the resulting isolated copy. Stop the prior QA server before starting another one on port 3017. Review changes in the copy do not carry back to the manual database.

For Phase 9B, select a mode after `tests\run-phase9b.cmd` passes on the current source. All three launch on `http://127.0.0.1:3017` and print the actual build, database mode and database path.

| Windows CMD | Where edits go |
|---|---|
| `call tests\phase9b-review.cmd persistent` | Dedicated QA `NexTrade-QA\manual-testing\manual.sqlite`. The existing manual launcher takes a SQLite backup before boot and migration. Use this mode for settings or records that should survive restarts. |
| `call tests\phase9b-review.cmd manual-copy` | A new disposable copy of `manual.sqlite`. Uses familiar accounts and records from the source at startup. Edits live in that copy only. |
| `call tests\phase9b-review.cmd` | A new disposable synthetic review copy with the verification fixtures. The launcher prints the snapshot's scenario guide and screenshot index. |

Stop the current QA server in its own CMD window with `Ctrl+C` before switching. The port can stay the same when the database changes. The persistent mode permits the verified application to migrate and update the manual QA database. The copy modes are appropriate for a review that should leave that database intact.

For Phase 9C, use `tests\phase9c-review.cmd` with the passing Phase 9C build and evidence directories. To keep the existing QA accounts and records on port 3017, pass `persistent` as the third argument. The launcher validates the phase, gate results and build fingerprints. It verifies the new SQLite backup's application ID and integrity before starting the application. The startup output identifies the build, database path, database mode, backup and server URL.
