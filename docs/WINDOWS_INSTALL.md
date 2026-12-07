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
