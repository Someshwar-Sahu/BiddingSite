# API & WebSocket Protocol Specification

## 1. REST API Endpoints

### 1.1. Authentication & Onboarding
- **`GET /api/auth/verify`**
  - Query: `?token={magic_token}`
  - Returns user profile, assigned role (`vendor` or `customer_observer`), and sets HTTP-only session cookie.
  - Response: `{ status: 'success', role: 'vendor', vendor_status: 'approved', user: { ... } }`

- **`POST /api/auth/register-profile`**
  - For first-time vendors completing registration.
  - Body: `{ token, company_name, gstin, contact_person, phone }`
  - Response: `{ status: 'pending_approval', message: 'Profile submitted for admin verification.' }`

---

### 1.2. Auction & Lot Management
- **`POST /api/auctions`** (Admin only)
  - Creates a new scheduled auction event with configuration parameters.
  - Body:
    ```json
    {
      "id": "PTA-EPACKPetro-07",
      "title": "Epack Petrochem Procurement Event",
      "customer_org_id": "org_epack",
      "scheduled_start": "2026-10-28T15:37:00+05:30",
      "duration_minutes": 45,
      "anti_sniping_minutes": 2,
      "extension_step_minutes": 3,
      "max_buffer_minutes": 30
    }
    ```

- **`POST /api/auctions/:id/lots`** (Admin only)
  - Adds a lot/product to the auction.
  - Body:
    ```json
    {
      "lot_number": 1,
      "product_name": "Imported Coal _Epackpetro-07",
      "category": "Non-PCB",
      "quantity": 500,
      "uom": "MT",
      "start_price": 13490.00,
      "reserve_price": 13500.00,
      "bid_decrement": 10.00
    }
    ```

- **`GET /api/auctions/:id/room-state`**
  - Fetches complete current state of an auction (lots, current lowest bids, remaining duration).

---

### 1.3. Invites & Direct Sharing
- **`POST /api/auctions/:id/invites`** (Admin only)
  - Dispatches invites to a list of vendor emails and generates observer tokens.
  - Body: `{ vendor_ids: ["vnd_01", "vnd_02"], send_email: true }`
  - Response: Array of generated access links and pre-formatted WhatsApp share strings.

---

### 1.4. Post-Auction Reports
- **`GET /api/auctions/:id/report`**
  - Returns the JSON outcome summary, $L_1$ winners, $L_2$ standbys, outbid counts, and total savings.
- **`GET /api/reports/:id/download`**
  - Streams the official generated 6-page PDF binary file (`application/pdf`).

---

## 2. Real-Time WebSocket Protocol (Socket.io)

### 2.1. Client $\rightarrow$ Server Events

| Event Name | Payload | Description |
| :--- | :--- | :--- |
| `join_room` | `{ auction_id: string, token: string }` | Client joins the WebSocket room and initializes session. |
| `submit_bid` | `{ lot_id: string, amount: number }` | Vendor attempts to place a bid. |
| `sync_clock` | `{ client_time: number }` | Request to synchronize local timer with server NTP clock. |

---

### 2.2. Server $\rightarrow$ Client Events

#### `room_joined`
Emitted immediately upon successful room connection.
```json
{
  "auction_id": "PTA-EPACKPetro-07",
  "status": "live",
  "role": "vendor",
  "server_time": 1730198220000,
  "end_time": 1730200920000,
  "lots": [
    {
      "id": "lot_coal",
      "product_name": "Imported Coal",
      "current_lowest_bid": 10720.00,
      "max_allowed_bid": 10710.00,
      "your_current_bid": 10720.00,
      "is_your_l1": true
    }
  ]
}
```

#### `bid_placed`
Broadcast to **all participants** in the room when a valid bid updates the lowest price.
```json
{
  "lot_id": "lot_coal",
  "amount": 10710.00,
  "new_max_allowed_bid": 10700.00,
  "timestamp": 1730198450000
}
```

#### `outbid_alert`
Emitted **only to the specific vendor** who held the previous $L_1$ and has now been overtaken.
```json
{
  "lot_id": "lot_coal",
  "new_lowest_bid": 10710.00,
  "message": "You have been outbid on Imported Coal! Next max bid is ₹10,700."
}
```

#### `clock_tick`
Broadcast every 1 second to maintain synchronized countdown displays.
```json
{
  "remaining_seconds": 2445,
  "is_extended": false,
  "hard_stop_remaining_seconds": 4245
}
```

#### `auction_extended`
Broadcast when an anti-sniping extension is triggered.
```json
{
  "lot_id": "lot_coal",
  "extended_by_minutes": 3,
  "new_end_time": 1730201100000,
  "reason": "Competitive bid placed in the final 2 minutes."
}
```

#### `lot_closed`
Broadcast when a specific lot reaches its closing deadline.
```json
{
  "lot_id": "lot_coal",
  "winning_bid": 10720.00,
  "reserve_met": true,
  "status": "closed"
}
```

#### `error_message`
Emitted directly to a client when a bid submission is rejected.
```json
{
  "code": "INVALID_BID_AMOUNT",
  "message": "Bid of ₹10,730 exceeds current maximum allowed bid of ₹10,710."
}
```

### Admin auction creation references

`POST /api/admin/auctions` takes the selected organization, an eligible responsible employee and the auction configuration. The server allocates the reference in the creation transaction and returns it in `auctionId`. The former Builder preview endpoint is retired. Use the returned reference for subsequent API calls and invitation URLs. Auction edits keep the original reference and organization.
### Fee agreement history

Authenticated Admin can read `GET /api/admin/billing/fees/:org`. The buyer route `GET /api/customer/billing` derives the company from the authenticated session. Both accept zero-based `page` and optional `historySearch` (up to 120 characters after trimming). The search applies to that company's authorized offer, activity and agreement history before pagination. The workspace renders 20 records per page and uses a lookahead record to enable pagination. Current agreement and pending-offer status are independent of the history filter. Before initial agreement, detailed history remains visible to authorized billing contacts and Admin. Existing fee notification audiences and socket events are unchanged.

### Phase 5 quotations

- `POST /api/customer/tender-requests` and `POST /api/admin/auctions` create the procurement record and its quotation association together. Browsers send an `Idempotency-Key` UUID per submitted payload. A matching authenticated replay returns the original record ID, and reuse with different details is rejected. Existing API callers may continue using the routes without a key. Tender drafts issue once buyer specification approval and Admin review match the current revision and billing is ready. A valid direct Admin creation can issue immediately. Missing billing prerequisites leave an associated pending record or an unissued draft.
- `GET /api/{admin|customer}/billing/quotations` accepts `kind=service|token`, `q`, `status` and zero-based `page`. `GET .../procurement/{tender|auction}/:source` returns the scoped summary or `null`. `GET .../:id` returns the version history. `GET .../:id/:revision/pdf` returns an authorized versioned attachment. Bank values are limited to eligible current accepted documents for Admin or the authorized billing contact.
- Admin can search eligible purchase companies through `GET .../token-companies?q=...` and create a standalone draft through `POST .../token` with `organizationId`, `quantity`, `operationId` and optional `expectedUnitPricePaise`. The server derives the price and rejects an outdated preview. In quote versions `fee_paise` is the immutable unit rate, `totalPaise` is the full quote amount, and the standalone `token_quantity` is stored with the obligation. A procurement quote has one billing unit. Later settlement must use `totalPaise`, including for multiple tokens.
- `POST .../:id` reuses the versioned `draft`, `issue` and `accept` workflow. Exact version and terms confirmation are required, and only effective billing contacts accept. Acceptance records consent. Bank verification, entitlement issuance, financing decisions and launch authorization belong to later phases.
- Declined requests linked to billing are archived from Admin intake by the existing removal route. The quotation, tender and buyer history remain accessible within existing authorization rules.

### Phase 6 payments and tokens

- Authenticated `GET /api/{admin|customer}/billing/payments` lists accepted quotation versions. It accepts `q`, `status` and zero-based `page`. `GET .../:id/:revision` returns the balance and scoped claim history. The route uses original quote amount, including purchased quantity, and does not treat an offer deadline as the expiry of an accepted payable obligation.
- `POST .../:id/:revision/claims` accepts the as-shown transfer reference, amount in INR as a decimal string, date, method, displayed receiving bank version and operation UUID. A claim is a submission only. Signed-in assignees and designated billing contacts can report a pending claim at `POST .../claims/:id/report`, which revokes the finance link and alerts Admin.
- Admin `POST .../claims/:id/decision` independently verifies the cash credit, bank reference and date, and any TDS evidence, or rejects the claim with a reason. `POST .../claims/:id/reversal` requires the individual Security PIN and appends compensating entries. `POST .../:id/:revision/unallocated` records independent credits against closed versions for external reconciliation, with no settlement, receipt or reassignment effect.
- `POST .../:id/:revision/link` authorizes creation/replacement or revocation with an operation UUID and optional expiry in days (default 30). The secret is provided once as a browser URL fragment. The finance page clears the fragment and sends a bearer header to `GET|POST /api/finance/payment`, using no session cookie. The API binds the exact accepted version and current bank version. Invalidated links are denied even when an outstanding balance remains.
- `GET .../docs/:claimId/acknowledgment` and `GET .../docs/:claimId/receipt` use the associated immutable quote for financial branding. The acknowledgment describes the original claim. A receipt requires a verified decision and exposes a clearly marked reversal if applicable.
- `GET /api/{admin|customer}/billing/tokens` gives scoped purchase batches and the available count. `GET .../tokens/:id/:ordinal` returns a stable purchase entitlement ID and the allocated cash and verified TDS from contributing receipts. Token ranges are derived from the immutable purchase quantity and original price. The API has no redemption or payout mutation in this phase.

### Phase 7 financial authorization

- `GET /api/{admin|customer}/billing/pay-later` lists requests with `q`, `page` and `status=pending`. Admin may filter by immutable `company` ID and open the separate `GET /api/admin/billing/pay-later/companies` directory. Customer lists use the active session’s company.
- `GET /api/{admin|customer}/billing/pay-later/quotation/:id/:revision` reads an accepted version’s arrangement, outstanding amount, eligibility and applicable deadline. `POST /api/customer/billing/pay-later/quotation/:id/:revision/request` submits the displayed `dueAt` in epoch milliseconds, a reason and an operation ID. `POST .../token` reserves one available token from the supplied `issueId`. Both write routes require the assigned active employee or an active authorized billing contact.
- `POST /api/{admin|customer}/billing/pay-later/request/:id/decision` accepts an operation ID, action and reason. The customer can withdraw an undecided request. Admin can approve, reject or extend, and an extension requires the prior deadline in epoch milliseconds and the new deadline in ISO 8601 with a timezone offset.
- Admin `POST /api/admin/auctions/:id/control` accepts `action: "start"` with a reason. It uses the same immediate transaction as the scheduler. Launch requires an authorized current accepted quotation and an eligible approved schedule. Financial holds remain operationally scheduled and missed starts require a new future schedule. Internal procurement preview is available to the existing authorized roles. Vendor and external observer access require operational invitation eligibility.
- Tokens now return allocated and consumed counts per purchase, and the ordinal record links to a reservation when present. A token is consumed by the same committed launch event that starts bidding. The vendor room state and mails omit billing data.

#### Company financial navigation

- Admin Payments starts at `/admin/billing/payments`. Company workspaces use `/company/:companyId`, exact quotation detail uses `/company/:companyId/quote/:quoteId/:revision`, and the global queue uses `/pending`. The prior quotation query links stay supported.
- Admin payment directory uses `GET /api/admin/billing/payments/companies`; company headers and paginated records use `.../companies/:companyId` and `.../companies/:companyId/records`. The pending queue uses `.../queue` and supports the reported-claim filter. Company records accept `section`, `q`, and `page`. Detail reads can validate a company ID and optionally focus one submission. These are projections of the existing authorization and financial records.
- Admin Tokens starts at `/admin/billing/tokens` and opens a company at `/company/:companyId`. Its API uses `/tokens/companies`, `/tokens/companies/:companyId` and `/tokens/companies/:companyId/pending` under the same Admin Billing prefix. Buyer pending purchases use authenticated `GET /api/customer/billing/tokens/pending` tied to their own company. Only issued, valid purchase ranges contribute to availability.

### Billing overview and accounting export

- `GET /api/admin/billing/overview` provides aggregate or exact-company summaries via the optional `company` parameter. `GET /api/admin/billing/companies` accepts `q`, zero-based `page`, `status` and `attention=reconciliation`.
- `GET /api/customer/billing/overview` requires an active company fee agreement. It derives the company from the customer session and filters actions by the existing billing authorization. Company totals, deadline and activity records carry neither Admin queue data nor bank credentials.
- Authorized buyer actions may include a display title, status, exact `amountPaise` and `deadline` as a Unix timestamp in milliseconds. Amount and deadline are null when the source record has no applicable value. Recent activity may include an amount from the corresponding payment, completed refund or fee record. The activity event title identifies its meaning.
- `GET /api/admin/billing/accounting.csv` takes optional `company`, `kind`, `from` and `to` filters. Dates are inclusive IST dates. Rows represent posted ledger entries and verified unallocated credits. Reversed entries and recorded corrections remain distinguishable. The export omits bank references and protects spreadsheet cells.
- Admin Settings is served at `/admin/settings/:section`. Configuration writes continue to use the existing protected `/api/admin/billing/settings` APIs. The earlier Settings URL redirects to the applicable section and preserves company and contact parameters.
- Payment summaries distinguish gross verified cash, cash allocated, verified TDS applied, excess cash and separately recorded unallocated cash. Company totals are exact decimal strings in paise, independent of the current records page. Receipt presentation uses the persisted original fields and marks excess as cash. Approved TDS allocations are bounded by the amount outstanding, so unapplied TDS is zero under the current policy.
- Pay-later directory reads support `state` filtering, and request lists support `pending`, `approved`, `rejected` and `withdrawn`. Customer `GET /api/customer/billing/pay-later/eligible` lists payable service quotations currently eligible for a request by that user. Directory, history and eligibility lists are paginated. All financial mutations still use the existing transactional endpoints.
- Phase 9B supplier security uses `GET /api/vendor/security` for the supplier's recovery-email status, `POST /api/vendor/security/change-pin` for credential changes, and `/api/vendor/security/request-email-verification` and `/api/vendor/security/verify-email` for attesting the registered address while signed in. The public recovery request, check and reset routes remain under `/api/vendor/security/recovery`. `POST /api/admin/vendors/:id/pin-recovery` is the audited assistance entry point. Credential updates revoke the supplier sessions and their room authority. See [Vendor access and bidding seats](VENDOR_ACCESS_AND_SEATS.md).

- `GET /api/{admin|customer}/billing/tokens/:id/units?page=0` returns at most 20 individual entitlements from the specified issuance, including their current lifecycle labels. The customer realm uses the session company. The Admin realm can request a company-scoped lookup. Funding and history for a single entitlement remain at `GET /api/{admin|customer}/billing/tokens/:id/:ordinal`.
- `GET /api/admin/billing/accounting.xlsx` accepts the same company, entry-kind and inclusive IST date filters as `accounting.csv`. XLSX contains encoded text cells, real Excel date values and numeric INR for monetary values within spreadsheet precision. Exact larger values are written as text.
- The Admin UI at `/admin/auctions/:auctionId/edit` submits to the existing `PUT /api/admin/auctions/:id` guard and validation path. No additional auction or commercial authorization is available through the new page.
