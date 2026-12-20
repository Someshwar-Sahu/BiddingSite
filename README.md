# NexTrade Auctions

NexTrade is a B2B reverse-auction platform for corporate procurement. It connects buyers, suppliers, approved observers and NexTrade Operations through separate secured portals. The platform facilitates procurement events and commercial platform services. The buyer and supplier remain responsible for their procurement contract.

## Application features

- Corporate registration, approval, employee assignment, tender review and specification approval.
- Scheduled multi-lot reverse auctions, vendor onboarding, real-time bidding, anti-sniping and isolated observer access.
- Company fee negotiations, quotations, manual bank transfer verification, payment receipts, pay-later authorization and company-owned auction tokens.
- Cancellation, refunds, token restoration, independent financial restrictions and settlement reports.
- Company-scoped billing workspaces, accounting exports, versioned legal documents, Help Centers and audit history.

## Runtime and project structure

Windows x64, Node.js **24.12.0** and npm **11.21.3** are the verified runtime. The backend uses TypeScript, Express, Socket.IO, SQLite (better-sqlite3), PDFKit and Sharp. React and Vite build the Admin, customer, vendor, observer, finance and public frontend assets. Configured SMTP handles email.

| Location | Purpose |
|---|---|
| src/ | Backend, authorization, database migrations, financial logic and documents |
| client/ | React portals, shared components and styles |
| dist/ | Latest verified compiled backend and frontend |
| scripts/ | Build, integrity, Windows operations, backup, restore and packaging utilities |
| tests/ | Local automated tests, fixtures and verification launchers |
| docs/ | Engineering, legal and operational references |
| data/, storage/ | Persistent document storage |
| NexTrade-QA/ | Required historical migration fixtures, verification evidence, verified production artifacts and isolated manual QA |

## Development and maintenance

In Windows CMD, from the checkout:

```cmd
cd /d "E:\Projects\BiddingSite"
node -v
npm.cmd -v
```

For a new development installation, follow [Windows installation](docs/WINDOWS_INSTALL.md). For a deliberate source change, the build command is npm.cmd run build:all. The current checkout already contains the verified build.

For the persistent synthetic QA application on port 3017, stop the previous QA server and run:

```cmd
cd /d "E:\Projects\BiddingSite" && call tests\manual-qa.cmd start "E:\Projects\BiddingSite\NexTrade-QA\phase10-release-uEeoae"
```

The manual QA launcher uses its existing isolated database and backup protections. The verified build and recovery dependencies remain at their original locations.

## Production deployment

See [Production release handoff](PRODUCTION_RELEASE_HANDOFF.md) for the verified archive, private environment configuration, secure data transfer, startup, backups, restoration, Gmail and Ngrok checks, and host capacity verification.

From an authorized, configured production installation:

```cmd
start-nextrade.cmd
```

Use status-nextrade.cmd, backup-nextrade.cmd and stop-nextrade.cmd in a separate CMD as needed. The restore, verification and packaging CMD scripts provide the associated maintenance functions. The general release ZIP contains neither private environment configuration nor database records. Before commercial launch, complete the outstanding operational and legal publication prerequisites.

## Engineering and legal references

- [Architecture](docs/ARCHITECTURE.md), [database schema](docs/DATABASE_SCHEMA.md), [auction rules](docs/AUCTION_RULES_AND_LOGIC.md), [role workflows](docs/WORKFLOWS_AND_ROLES.md) and [API and WebSocket specifications](docs/API_AND_WEBSOCKET_SPEC.md) describe the system design and existing interfaces. Some historical descriptions predate billing.
- [Vendor access and seats](docs/VENDOR_ACCESS_AND_SEATS.md) records the verified supplier entry and session rules.
- [Legal drafting record](docs/TERMS_DRAFT.md), [owner legal decisions](docs/LEGAL_OWNER_DECISIONS.md), [legal reference and compliance](docs/LEGAL_REFERENCE_AND_COMPLIANCE.md), [data inventory](docs/LEGAL_DATA_INVENTORY.md), [privacy operations](docs/PRIVACY_OPERATIONS.md) and [privacy notice draft](docs/PRIVACY_PROCESSING_NOTICE_DRAFT.md) retain legal and accounting prerequisites.

Prior implementation decisions, acceptance matrices, reports, superseded documents and unused QA artifacts are recoverable through the protected archive recorded in the production handoff. The original legal text and version history remain in the application source.
