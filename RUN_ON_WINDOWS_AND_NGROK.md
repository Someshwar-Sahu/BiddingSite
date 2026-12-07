> These instructions document the original dependency-inclusive archive. For the portable candidate use [Windows installation and verification](docs/WINDOWS_INSTALL.md).

# NexTrade / BiddingSite — launch without reinstalling packages

This package contains the original `node_modules`, compiled backend (`dist/`), compiled frontend (`dist/client/`), complete source, and test scripts. **Unzip the entire folder.** Do not open `node_modules` or delete `dist`.

## Before launching

- Recommended destination: **Windows 64-bit (x64) with Node.js 22 LTS or newer** (both `node` and `npm` should work in a terminal). Other operating systems/architectures may require platform-specific dependencies. The included SQLite package has Windows x64 and Linux x64 binaries.
- Open **Command Prompt or PowerShell** in the extracted `BiddingSite_Complete_Fixed` folder (the one containing `package.json`).
- This ZIP does not contain any previously populated `auction.db`; the original upload didn't contain one. The first launch creates a fresh database. For existing auction history, copy your original `auction.db` separately to this folder before launching (back it up first).
- A safe `.env` with **no passwords/keys** is included and already sets `APP_BASE_URL=https://problem-reborn-lugged.ngrok-free.dev` (your supplied fixed ngrok domain). Do not change it unless your ngrok domain changes. If earlier invitation links used `localhost`, generate fresh links after restarting the app.
- To send real emails, configure your own `SMTP_USER`/`SMTP_PASS` or Resend credentials; if left blank, invitation URLs are displayed in the server terminal (offline email simulator).

## The two commands

**Terminal 1, inside the extracted project folder:**

```powershell
npm start
```

The app listens on `http://localhost:3000` by default. If you have never configured an administrator in this database, visit `http://localhost:3000/admin/setup` to create the initial admin.

**Terminal 2, using your existing ngrok executable/installation:**

```powershell
ngrok http --url=problem-reborn-lugged.ngrok-free.dev 3000
```

This is the **exact command you supplied**. It requires ngrok to be installed, authenticated, and authorized to use this domain on your ngrok account. Keep both terminal windows open. When the ngrok tunnel says it is forwarding successfully, use `https://problem-reborn-lugged.ngrok-free.dev` on another device. The frontend, backend, and Socket.IO connect on **the same public hostname**; do not expose port 5173 or use the frontend-only Vite server for deployment.

Important: ngrok itself must be available on that laptop. Node.js alone does not install ngrok. Exposing this application publicly enables access to the login pages, so use strong admin credentials and do not share onboarding tokens publicly.

## Optional diagnostic checks

```powershell
node -v
npm run test:smoke
```

`npm start` automatically checks the Node version, SQLite native binding, and presence of frontend/build files before running the backend. `npm run test:smoke` runs real HTTP, WebSocket, auction, bidding, onboarding, and PDF smoke checks against an **in-memory** test database, so it does not erase `auction.db`. The smoke check creates temporary PDF outputs under `storage/reports` and `data/reports`; those can be cleaned up after testing.

You do **not** need `npm install` or `npm ci` to run the prepared package on a compatible Windows x64 installation. If editing source later, run `npm run build:all` to rebuild the backend and frontend (this command requires native build tools/dependencies present for that OS; they are bundled for Windows x64).

## Troubleshooting

- **Admin login loops / starts with a setup screen:** First run on a fresh database requires admin setup. If you have old data, make sure your previous `auction.db` is in the correct folder and the `DATABASE_PATH` in `.env` points at it.
- **Bid button disabled:** Supplier must have completed setup, be approved, have a valid auction invitation, and hold their company's *primary bidding seat*. A mirror terminal can request control after the primary relinquishes it.
- **Auction remains scheduled:** Check your local date/time and auction schedule. The fixed form sends timezone-aware UTC timestamps, and the server transitions to LIVE when the start time arrives.
- **INVALID_BID:** First bid must be at most the ceiling/start price; each later bid must be at most `(current lowest - decrement)`. Bids must be positive.
- **Invitation expired/revoked:** Ask the admin to issue a new active link. Supplier dashboard hides inactive invitations.
- **Tunnel works but links say localhost:** The supplied `.env` already sets `APP_BASE_URL=https://problem-reborn-lugged.ngrok-free.dev`. Restart `npm start`, verify the tunnel is forwarding, and regenerate links that were previously created with `localhost`.
- **Native SQLite module cannot load:** Check `node -v`, operating system/architecture; Node.js 22+ is required, and Windows x64 is the prepared binary platform.
- **Email not received:** With no SMTP or Resend credentials, the offline email simulator logs the generated link to Terminal 1 instead of sending email.

## What's not verified

A live Windows desktop/browser test and your **actual ngrok tunnel** have not yet been run in the audit environment. Your fixed tunnel command was provided after the initial audit and is now included, but still requires live validation on your ngrok account. The original `node_modules` was not reinstalled, scanned for malware, or independently verified against npm online; registry access was unavailable. Top-level dependency resolution and bundled Windows x64 binary formats were checked, and the compiled app/SQLite ran under Linux Node 22. The supplied Vitest suite requires the Windows-specific native build dependencies in this ZIP and could not be executed on the audit Linux host. See `AUDIT_REPORT.md` for what *was* tested.
