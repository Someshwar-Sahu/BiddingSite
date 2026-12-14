# Vendor access and bidding seats

An invitation identifies an auction and supplier. The PIN authenticates the supplier. Previously, the login API could issue a session and return the original invitation URL. If the signed-in supplier did not own that invitation, the live-room route redirected back to login with the same destination. The login page accepted that destination even with a valid supplier session, causing a loop. The keyless route previously returned an invitation requirement before login.

Signed-out requests for ordinary auction URLs now lead to supplier login. The login page and API use the same internal auction-path allowlist. An authenticated request reaches the existing invitation checks. A supplier without access sees an HTTP 403 page with a link to their Supplier Hub. The page contains no auction or supplier details. Same-supplier renewal of a stale invitation and independent observer-link routing retain their existing behavior. [Public routes](../src/routes/public.routes.ts) · [Login API](../src/routes/auth.routes.ts)

## Vendor credentials

| Area | Current behavior |
|---|---|
| Issuance | Operations can invite a vendor directly. Company association and auction creation can also create onboarding invitations. A pre-verified profile receives PIN-only setup. Full onboarding collects KYC and uses email OTP when the provisional address must be replaced. |
| Routes | /vendor/onboard or /vendor/setup-pin renders the UI. /api/vendor/onboard-info resolves setup, /api/vendor/send-email-verification provides the applicable OTP, /api/vendor/complete-onboarding records the credential, and /api/vendor/login authenticates it. |
| Credential | The supplier chooses a login credential. The current validation accepts six or more trimmed characters, including digits or a password. The UI confirms the entry. The Admin financial Security PIN is separate. |
| Security | New credentials use individually salted scrypt and constant-time comparison. Successful legacy login upgrades the hash. Ten counted failures per normalized account trigger a block within a 15-minute, in-process window. The counter resets on restart and is local to the process. A successful login issues a 30-day cookie-backed vendor session. |
| Links | Direct setup links expire after 14 days. A current, non-revoked supplier auction invitation may also enable initial setup within its own expiry. Rotation rejects historical direct tokens. Completion clears the direct setup token. Pending, already-configured, revoked and blacklisted accounts cannot replace a PIN through this flow. Revocation and deactivation invalidate established access. |
| Lost PIN | An approved supplier can request email recovery from the login page. Operations can initiate recovery for an eligible supplier with a verified address. First-time invitations still lead to setup for eligible incomplete accounts. |

[Vendor onboarding](../src/vendor-onboarding.ts) · [Vendor APIs](../src/routes/vendor.routes.ts) · [Vendor security API](../src/routes/vendor-security.routes.ts) · [Password and session helpers](../src/auth.ts)

## Bidding seats

A supplier record and its vendor platform user authenticate as one company identity. Separate sign-ins produce distinct sessions. Team roster records track contacts and roles without provisioning independent logins. Suppliers with the same display name retain separate immutable IDs.

The server keys a seat by auction ID and supplier ID. The first eligible socket takes the seat, and other sessions for the same supplier join as read-only mirrors. The room response identifies the supplier and tells the client whether it holds the seat. It does not identify an individual representative. The holder can relinquish the seat, and an eligible waiting session may claim it. There is no queue or round-robin order. Seats are independent across auctions.

The same authenticated session can reclaim a seat during a 60-second disconnect grace period. On expiry, another eligible session may claim it. The server checks the current session, exact active invitation, owning socket and lot scope on each bid. Revocation invalidates applicable vendor access. [Socket arbitration](../src/sockets/auction-socket.ts) · [Roster API](../src/routes/vendor.routes.ts) · [Vendor client seat controls](../client/src/vendor/VendorBiddingApp.tsx)

The dedicated Phase 4A run verified seat isolation, same-session reconnect and independent auctions. Rejoin regression verified mirrors, idempotent rejoin and a colleague claiming a seat after a role switch. Vendor revocation verified that established accounts lose access. Event scoping and property tests verified scoped events and bid persistence. The complete 60-second abandonment timer and a separate voluntary relinquish UI journey were inspected in source without a new executed check.

The owner approved Phase 4A progression with one unresolved observation. After explicitly signing out and signing back into the same supplier account, the new session displayed read-only bidding and a Claim Seat control in the original live auction. The preliminary Phase 5 work will verify the approved distinction between explicit logout and temporary connection loss, then check that the Claim Seat control reflects server eligibility. The earlier reconnect pass applies to the same authenticated session.

Phase 5 source inspection traced the observation to logout deleting the vendor session before the socket disconnect handler reserved its seat. The updated handler reserves a seat only for a still-valid session. Explicit logout releases an existing disconnected reservation for the signed-out session, so a connected mirror can claim availability immediately. A different active session remains in control of its seat. The bounded Phase 5 socket test covers reconnect, both logout orders and voluntary relinquishment. Owner execution is pending.

Owner-run `phase5-quotations-g9fA1Y` passed the dedicated socket regression. The verified seat code and test were carried forward without changes during the quotation corrections. The Phase 5 checkpoint introduces no new vendor financial access.

## Phase 9B supplier navigation and credentials

Supplier Hub separates current invitations and upcoming entries from paginated historical tenders, with terminal state filters and links to existing supplier reports. Account & security shows the supplier's registered email, PIN status and eligibility for email recovery. The auction page prioritizes live lot controls and keeps the existing procurement terms reachable on the same page.

Change PIN requires a valid supplier session, the current credential and matching replacement credentials under the existing six-character minimum. A successful change or reset replaces both stored credential hashes, revokes the supplier's HTTP sessions and security links in the same transaction, disconnects that supplier's live sockets and releases its seats. Signing in again restores access under the ordinary room and seat rules. The auction and other suppliers continue as before.

A recovery link is scoped to one supplier, registered email and purpose. Links use a 256-bit random value, a SHA-256 digest, a 30-minute lifetime and atomic single-use consumption. Reissue supersedes the previous link. Address, status and approval changes revoke outstanding links. The reset page removes the link fragment from the address bar. Public requests give a generic response and use persistent request limits. Admin assistance requires a verified registered address and a recorded reason. The Admin receives a delivery result and audit reference.

Verified-email eligibility comes from durable OTP proof recorded by onboarding or confirmation of the currently registered address while signed in. Preexisting vendor records and PIN-only activations may require confirmation. A supplier with no verified address and no usable credential needs help from NexTrade Operations. The app has no override for that proof requirement. Credential notices contain event details and are retried without including credentials. Live external delivery remains a Phase 10 check.
