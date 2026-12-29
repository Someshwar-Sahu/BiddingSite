# Standard Windows operations

## Phase 7 release check

From the Standard checkout in CMD run `node NexTrade-QA\run-standard-phase7.mjs` once. Preparation uses a fresh stage and pinned npm 11.21.3. It needs npm registry access for installation and audit. The runner copies deployment inputs and local tests, uses synthetic accounts and captured mail, and keeps Ngrok off. Preserve the pass records under NexTrade-QA. Review failures before the single allowed repair cycle. A failed build or missing evidence blocks release. Review development dependency findings separately and leave the Vite development server off.

For an approved candidate on the target Windows PC, run `node scripts\standard-host-check.mjs` in the extracted installation after verification. It measures 400 authenticated loopback reads with 20 concurrent clients and an in-memory database. The reported latency is specific to that computer. It does not establish live bidding capacity or internet reliability.

Use `call start-nextrade.cmd` after a terminal interruption. The launcher checks the previous owner, waits up to 15 seconds for process exit and verifies the ports before archiving stale state. Live processes, ambiguous IDs or occupied ports block a conflicting launch. Never delete the record to force a start. Normal shutdown remains preferable.

## Installation

Use Windows x64 and Node.js 24.12.0. Phase 6 prepares a candidate only. Keep the installation in its own private local folder outside NexTrade-QA and away from Advanced. Use a separate database, reports, credentials, port and tunnel. Never transfer synthetic records.

1. Run `call package-nextrade.cmd` from a fresh compiled Standard stage only. The Phase 6 operations test already does this. Preserve its NexTrade-QA\NexTrade_Standard_Candidate.zip. Extract into an unused directory.
2. In CMD in that directory run `call verify-nextrade.cmd` before adding any files. Run `if not exist .env copy /-Y .env.example .env`. Keep secrets private and outside the ZIP.
3. Leave the tunnel off. Run `call start-nextrade.cmd`. Complete initial Admin setup privately at http://127.0.0.1:3018/admin/setup. Keep the window open. Use another CMD in the same directory for `call status-nextrade.cmd` and `call stop-nextrade.cmd`.
4. After an interrupted shutdown retry start. A stale record is archived only after ownership and port checks. If blocked, check status and inspect the original window and logs. Do not delete the ownership file or terminate unknown processes.
5. After approval for public use, stop, configure private mail settings and authenticate Ngrok separately. Set APP_BASE_URL to the assigned HTTPS origin and NEXTRADE_TUNNEL=on. Restart and check status. Test outbound links with controlled recipients only.
6. Stop before a planned transfer. Run `call backup-nextrade.cmd` and secure the verified directory and configuration separately. In a fresh verified extraction with its own private .env and no existing database, before first start, run `call restore-nextrade.cmd "D:\Backups\StandardCopy"` substituting the actual verified backup folder. Keep the previous installation offline and intact. Verify the restored records locally before switching over. Roll back by stopping the new instance and returning to the original only if there are no newer writes to reconcile.
