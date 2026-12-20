# Windows development installation and verification

The verified configuration is Windows x64, Node.js 24.12.0 and npm 11.21.3. See [Production release handoff](../PRODUCTION_RELEASE_HANDOFF.md) for source-free production installation, prebuilt native dependencies, environment setup, and recovery.

## Development installation

Use a fresh development checkout or isolated copy. Run in Windows CMD:

```cmd
node -v
npm.cmd -v
npm.cmd ci --include=dev --include=optional
npm.cmd run build:all
```

The lockfile includes platform-specific optional packages. The pinned npm version preserves the project's dependency lifecycle policy. SQLite and Sharp use compatible published Windows prebuilds. If older npm attempts native source compilation, use the pinned runtime and follow the documented isolated installation fallback in the production handoff. Preserve the existing working dependency installation until verification succeeds.

For explicit owner-run QA, retain the existing NexTrade-QA/browsers Chromium cache and the recovered baseline suites under NexTrade-QA/billing-phase0-baseline/tests. OpenSSL, pdfinfo, pdftotext and pdftoppm must be available on PATH for relevant browser/mail/PDF suites. Local test launchers create isolated SQLite records and local SMTP capture. Run the appropriate focused suite for the changed functionality. For current release verification, see the commands and dependency retention notes in the handoff.

## Build and persistent QA

The current root dist matches the approved Phase 10 build, so a housekeeping operation does not require a rebuild. Root node_modules supports the verified current build. Historical stages may use the retained NexTrade-QA/candidate/node_modules junction target.

The persistent QA launcher operates on NexTrade-QA/manual-testing/manual.sqlite, with verified backups before necessary migrations. Use the exact current-stage command in [README.md](../README.md), and stop the previous server before reusing port 3017. Keep synthetic QA away from production configuration, databases, recipient addresses and backups.

The source-free ZIP includes production dependencies and maintenance scripts and uses its own manifest. On the destination PC verify it with verify-nextrade.cmd before adding .env or database files. Use the managed launcher and private backup/restore procedures in the production handoff.
