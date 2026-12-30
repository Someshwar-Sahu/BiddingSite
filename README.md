# NexTrade Auctions

NexTrade supports Purchase auctions with descending bids and Sale auctions with ascending bids. The corporate website has a separate build from the auction portals.

---

## Key Features

- **Reverse Bidding Engine**: Automated calculation of maximum allowed bids based on current lowest bid ($L_1$) and decrement steps.
- **Independent Multi-Lot Support**: Host multiple distinct items (e.g., Coal in MT, Pallets in Nos) simultaneously within the same auction room with isolated state.
- **Magic Link Authentication**: One-time profile onboarding with GST/contact verification for first-time vendors, followed by 1-click frictionless entry for all future auctions.
- **Customer Spectator Mode**: Read-only live dashboard for the corporate buyer (e.g., Epack) to monitor live price drops and calculated procurement savings in real-time without interfering with bidding.
- **Dynamic Anti-Sniping with Absolute Hard Stop**: Auto-extends the clock by 2–3 minutes if a competitive bid is placed in the final minutes, capped by an absolute buffer (e.g., max 15–30 minutes) to prevent endless extension loops.
- **Automated 6-Page PDF Audit Report**: Generates an executive summary, lot breakdown, full bid log, L1/L2 standby contingency, and total procurement savings.
- **Lightweight & High Performance**: Built to deploy effortlessly on **Railway** with persistent WebSocket connections and zero sleep downtime.

---

## Local files

The QA suite, internal guides and planning documents stay in the owner’s workspace. A fresh clone does not include these files.

## Quick Tech Stack Overview

- **Backend**: Node.js (Express / Fastify) + TypeScript
- **Real-Time Engine**: Socket.io (WebSockets with automatic fallback and room partitioning)
- **Database**: SQLite (via `better-sqlite3`) for local development / PostgreSQL for cloud scale
- **Email Service**: Nodemailer over Gmail App Password (₹0 setup for 20–30 vendors per event)
- **Report Generation**: PDFKit / Puppeteer for pixel-perfect PDF settlement reports
- **Cloud Hosting**: Railway (continuous 24/7 container execution with persistent WebSockets)

---

## Project Structure

```
BiddingSite/
├── client/                           # Corporate website and portal interfaces
├── src/                              # Backend and auction rules
├── scripts/                          # Build and operations scripts
├── package-lock.json
├── package.json
├── tsconfig.json
└── README.md
```

---

## Development & Collaboration Protocol

To ensure deep understanding and hands-on mastery of the codebase:

1. **Hands-On Coding**:
   - The assistant provides terminal commands, structured explanations, and production-grade code snippets.
   - The developer writes and inspects the code manually into their workspace to learn the mechanics of every component.
2. **Strict Test-Driven Discipline (TDD)**:
   - Every module (Bid Calculator, Anti-Sniping Timer, Magic Link Auth, Decrement Validator) **must** have dedicated test files before or alongside implementation.
   - **Dual Testing Standard**:
     - **Positive Tests**: Verifying the expected happy paths (e.g., valid decrement placed, timer extension triggered, L1 updated).
     - **Negative Tests**: Verifying intentional rejections and boundaries (e.g., bid > max allowed, bid from unapproved vendor, bid after hard stop, invalid decrements, concurrent duplicate bids).




## Windows installation

The portable candidate includes compiled assets, source and a lockfile. On the verified Windows x64 configuration use Node 24.12.0 with npm 11.21.3. Install development and optional dependencies for QA, or production dependencies to run the packaged build.

## Optional tunnel

Set APP_BASE_URL to the origin you own before issuing invitations. The portable candidate supplies an environment template.
