# Reconciled billing requirements · draft

The controlling text remains NexTrade_Billing_Requirements_v2.md and NexTrade_Billing_Master_Prompt_v2.md. Every agreed v2 clause applies by reference. This reconciliation records implementation constraints and open proposals. No v2 policy differences have been approved.

The owner approved the Phase 0A supplement. Validate current active company membership for customer sessions. Disallow external observer fallback for authenticated customers outside the auction's organization, while preserving valid signed-out sharing. Require a revised future tender start and buyer approval when the existing approved start has passed. Implementation authorization currently covers 0A.1 only.

The owner accepted the verified 0A.1 implementation. After the owner confirms its Git checkpoint, 0A.2 authorization covers Admin creation of separate companies, Admin addition of employees to an explicitly selected company, and public registration pending private Admin review. Existing company policies remain company-scoped while membership and financial authority stay separate.

| ID | Preserved requirement or reconciliation |
| --- | --- |
| R00 | Facilitator model, mandatory commercial billing, manual transfer, preserve verified procurement and existing OTP. |
| R01 | Current-source compatibility, owner baseline evidence and explicit approval. |
| R02 | Admin company provisioning stays. Separate restricted agreement access from login and activation. |
| R03 | Preserve company reads and existing team administration. Assignment governs individual mutation. Billing contacts govern company fee responses. Additional authority pending. |
| R04 | Versioned mutual flat fee and counteroffers in integer paise. Company fee feeds new quotes. Override remains open. |
| R05 | Agreements take effect at mutual acceptance. A 30-day elapsed-time protection period is followed by a 10-day revision window. Start boundaries are inclusive and end boundaries exclusive. Proposals default to seven days, configurable by Admin before issuance. Customer counteroffers receive a fresh seven-day response window without resetting protection or the revision window. Only a window with no proposal renews automatically. |
| R06 | One obligation for each direct or converted auction. Independent quote and spec gates. Preserve accepted version until mutually superseded. |
| R07 | Versioned bank instructions, manual verification, scoped claims and immutable history. |
| R08 | Cash, TDS, excess, reversals and verification grace. Timing decisions pending. |
| R09 | Acceptance-based credit, company limit, independent restrictions and paid-event protection. |
| R10 | Snapshot cancellation cutoff. Eligible relief only. Commercial reason stays private. |
| R11 | One company pass per eligible settled lineage, indefinite validity, mutually exclusive cash refund and pass. |
| R12 | Manual admin transfer and completion, PIN, outgoing reference, locked entitlement, no bank details from customer. |
| R13 | Narrow no-login accepted quote capability. Digest, expiry, rotation, data minimization and one pending claim. |
| R14 | Recipient-level access, email, sockets and durable deduplication. Company alerts and individual delivery are separate. |
| R15 | Separate per-action Security PIN, persistent attempt limit, reset with existing admin password. |
| R16 | Accessible responsive billing surfaces, dependent search/selection, actionable states and clear confirmations. |
| R17 | Six PDF types and financial CSV, immutable evidence, scoped downloads. |
| R18 | Versioned platform terms, legal review, explicit and non-retroactive acceptance. |
| R19 | Additive migration, audit history, concurrency and isolated owner-run evidence. No legacy billing backfill. |
| R20 | A00–A22 plus recovered procurement baseline and manual UI evidence. |
| R21 | Resolve material decisions in small groups. |
| R22 | Owner-run execution, checkpoint approval, bounded final release. |

## Owner-approved supplement

The 8 December manual follow-up adds P0-01–P0-09. Distinguish creating a company, attaching an employee by immutable organization ID and admin review of public registration requests. Matching is advisory and Admin-only. Existing-company members inherit company rules without a new fee agreement. Preserve existing team administration. Fresh submission records buyer approval of the exact specifications. Material revisions, including schedule, require reapproval. No-op saves preserve approval. Admin review and billing gates stay independent. Display scheduling in Asia/Kolkata and preserve the canonical instant. Protect commercial numeric input without changing identifier strings. See PHASE_0A_CORRECTIONS.md for traceability.

## 0A.2 revised owner-approved acceptance

The public password-after-approval decision is superseded. Public applicants choose and confirm a password on signup. Email verification and a private Admin decision are independent requirements. Password-authenticated applicants may view status and resend verification before approval. Restricted authentication authorizes no procurement access. A verified and approved applicant signs in with the original password. A rejected applicant can view the decision status. The prior secure email invitation remains the completion path for migrated passwordless requests and directly invited employees.

The client directory prioritizes search and management, with separately opened company creation, employee addition and review. Admin verifies existing-company membership externally and explicitly selects an immutable organization ID. Company matching is private and advisory. The protected employee directory supports account state, activation rotation and audited access changes. Normal deactivation requires resolution of outstanding responsibility. Where current records do not support a safe transfer or assignment is unclear, normal deactivation is blocked. Emergency deactivation revokes sessions and retains procurement work for Admin review. Employee access, historical authorship and responsibility remain distinct. Full reassignment and assignment history stay in Phase 2.

The 9 December refinement supersedes the broad unassigned-work restriction. Company work without a recorded employee belongs in a separate list. Normal deactivation protects individual open responsibility and the last active buyer authorized to handle unassigned work. Historical or another employee’s work does not become the departing employee’s responsibility. The shared searchable selector remains explicit and keyboard-operable, with results overlaying the form.

The owner verified and accepted 0A.2. The accepted activity presentation starts with a bounded summary and offers all historical records through a paginated detail view. Individual and unassigned company work use bounded detail as well. This also applies to later growing billing and procurement collections.


### Accepted checkpoint and UI sequencing

Checkpoint 0A.3 is owner-approved on stage `phase0a3-amendments-7uQdab`. The owner accepted the current Admin Builder edit flow and deferred its dedicated editing interface to Phase 9 under R16. Phase 10 integrated verification under R20 includes that journey. The change concerns delivery sequence and UI presentation. Existing auction permissions and scheduling rules continue to apply.


### Preliminary checkpoint disposition

All four 0A checkpoints are owner-approved. Scheduling controls present date, time and timezone unambiguously within the control and preserve the exact timestamp when the selection is unchanged. Apply the shared scheduling approach to future billing deadlines where applicable under R16. This records the accepted UI standard and leaves the approved commercial policies intact.


## Owner-approved quotation and billing profiles

**R00, R06, R16 and R17.** Generate an original NexTrade service quotation for auction and procurement facilitation fees. Use the supplied quotation as a reference for information fields. Use NexTrade branding and actual own issuer data, terms and tax treatment. The quoted service fee is separate from vendor charges and auction procurement value. Include the quotation reference and version, issue and expiry dates, issuer and customer billing identities, tender or auction reference, service description and quantity, unit fee, total payable, amount in words where appropriate, applicable tax wording, commercial, payment and cancellation terms, and preparer/contact details. The current non-GST quotation remains a service quotation. A receipt separately evidences verified payment. Legal and tax wording awaits the approved professional review.

**R07, R15–R18.** Phase 3 provides an Admin-managed, versioned NexTrade Business Profile. It records trading name, actual legal provider name and constitution, correspondence address, email, telephone, logo, actual authorized signatory and designation when applicable, tax registration status and any legitimate registration identifiers required for documents. The current operating assumption is an individual service provider without GST registration. Changes to legal or tax status require controlled effective configuration and accounting review before tax treatment activates. Entering a GSTIN alone is insufficient. Receiving bank settings remain in their existing separately protected versioned workflow.

**R02, R03, R16 and R17.** Phase 3 provides a separate Admin-managed billing profile keyed to the immutable company organization ID. It holds legal customer name, billing address, GSTIN where applicable, billing contact name, email and telephone. Procurement identity, delivery facilities, procurement contacts and employee accounts remain independent. Staff changes leave company billing identity intact. Customer GSTIN is separate from issuer registration and tax treatment.

**R06, R07, R13 and R17.** Option B applies to both presentation and server authorization. Draft and awaiting-acceptance versions can be reviewed under the quotation permissions and omit bank instructions, payment submissions and finance links. An accepted version can expose its applicable bank instruction version to eligible authorized users, subject to payment restrictions. Expired and superseded versions cannot take new payments or offer current instructions. Authorized history may show previously accepted instructions clearly marked historical. Fully paid versions retain history and receipts, with no further unauthorized payment. Preserve the existing rotation, outdated-transfer reconciliation and link lifecycle policies.

**R06, R17 and R18.** Issuance captures immutable issuer legal identity/status, address, contact, logo version or immutable asset, applicable signatory, customer billing identity/address/GSTIN, service line, fee, tax treatment, issue and expiry dates and terms version. Attach applicable bank instructions only after acceptance, with the approved version and history. Current profiles affect subsequent documents. Draft information can be explicitly refreshed through the approved version workflow. Issued and accepted snapshots remain immutable. Preserve original artifacts or enough frozen rendering data to reproduce historical quotations, receipts and refund receipts.

### Phase 2 shared search and auction references

Use the shared `SearchInput` for record filtering and `SearchableSelect` for explicit immutable-ID selection. Both have controlled values, labels and consistent styling. Selection supports primary and secondary text, keyboard and pointer interaction, clear and empty states, and a bounded overlay that leaves surrounding layout in place. New billing interfaces use the shared controls from their first implementation. Phase 9 standardizes remaining legacy search surfaces.

New direct Admin auctions start with no company, employee or supplier selections. Selecting or clearing a company resets its dependents. Fetch employees, buyer master data and the supplier pool only for the selected company. The Admin-approved shared supplier directory remains available for explicit selection. Existing auction ownership and approved tender company associations remain fixed.

The server assigns the human-readable reference on successful direct creation or tender conversion. Existing references remain immutable and usable. No preview, regeneration or draft cancellation reserves a reference. Concurrent creation across companies with the same code must allocate distinct references. Preserve Phase 1 billing, quotation and business-profile decisions.

The Phase 2 requirements were accepted on `phase2-responsibility-BRaJ8C`, including the shared selectors, explicit company selection, dependent selection reset, immutable references and corrected employee activity pagination. Owner-run evidence and the 10 manual acceptance results are recorded in [ACCEPTANCE_MATRIX.md](ACCEPTANCE_MATRIX.md).

### Phase 5 quotation design commitment
The complete eight-section A4 layout and its automated and owner acceptance requirements in [QUOTATION_DESIGN_SPEC.md](QUOTATION_DESIGN_SPEC.md) are Phase 5 deliverables. Phase 9 refines presentation after the usable Phase 5 delivery.

### Phase 3 logo, profile and audit follow-up
Accept PNG, JPEG and WebP up to 5 MB and 4096 × 4096. Decode with resource limits, strip source metadata and preserve aspect ratio and applicable transparency in an optimized PDF-compatible PNG. The currently selected logo is public through a minimal version-aware endpoint. Historical assets stay private and immutable for the Phase 5 quotation snapshots in [QUOTATION_DESIGN_SPEC.md](QUOTATION_DESIGN_SPEC.md).

New customer billing forms suggest reliable organization details. Saved independent billing profiles take precedence. Explicit copying requires confirmation before overwriting entered fields, and the save step alone commits a change. Missing information remains missing. Quote issuance must validate actual document prerequisites when implemented.

Use shared search and selection controls and show compact, server-paginated audit events with authorized, masked field comparisons. Reuse reliably available information as reviewable defaults. Keep saved independent data and growing histories scoped, searchable and bounded.

Phase 3 was owner-accepted on `phase3-corrections-VHolac` with all 14 final automated checks and all 18 manual checks passing. [Acceptance matrix](ACCEPTANCE_MATRIX.md)

**R19, R20 and R22.** Phase 10 requires reproducible installation from the committed lockfile on clean Windows x64 and the intended production runtime and operating system. The extracted release must load and exercise both SQLite and Sharp and start using its own dependencies. Preserve evidence and tested installation and recovery instructions. Existing QA environments and junctions do not satisfy the clean release gate.
### Vendor verification and delivery sequencing

Phase 4A adds dedicated verification of existing vendor workflows after Phase 4 closure and before quotations. It covers vendor authentication, onboarding and KYC, invitations and scope, dashboard and specifications, bidding, timing, sockets, reports, notifications and concurrent auctions in disposable fixtures. Phase 9B covers vendor presentation and usability before integrated release verification. Authorized personal bidding history is in scope. Vendor performance scores, analytics and AI are excluded. Future changes affecting auction eligibility, schedules, launches, bidding, cancellations or reports require relevant vendor regressions. See the revised checkpoint sequence in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

The owner accepted Phase 4's final buyer navigation, agreement presentation, scoped history search and automatic updates on the verified `phase4-corrections-mKHzGx` build. Phase 4A begins after the owner confirms the Phase 4 commit. In Phase 4A, the persistent synthetic vendor accounts and reusable vendor auction fixture commands are mandatory. Preserve the manual database and historical auctions, back up before additive changes, and keep synthetic credentials in the ignored local QA credentials file.
### Phase 4A progression and Phase 9B PIN management

The owner approved Phase 4A for progression. The reported fresh-login bidding-seat state after explicit logout remains unresolved and is carried into the preliminary Phase 5 work. Final verification of that correction belongs in the Phase 5 checklist.

Vendor account settings, PIN change using the current credential, verified-email forgotten-PIN recovery, and appropriate Admin-assisted recovery are mandatory in Phase 9B. Use expiring single-use reset links, session invalidation after resets, credential-change notifications, and failed-attempt and rate-limit enforcement. Reuse existing auth and email infrastructure and keep vendor login credentials separate from the Admin financial Security PIN.

### Phase 5 commercial workflow correction

- **R04–R06.** Automatically associate one quotation with each formally submitted tender and direct Admin auction. A complete tender quotation issues once operational review and buyer approval apply to the current specifications. A complete direct auction quotation can issue when Admin creates it. Keep a pending record with actionable guidance when billing prerequisites are missing. Preserve prior versions and carry the same record into conversion.
- **R06–R08 and R11–R12.** Admin may prepare and issue a standalone token purchase quotation against the current agreed company fee. Quote units are positive whole tokens. Each eligible purchased token covers one auction, including after a fee change. Purchased tokens and eligible cancellation passes share the planned service entitlement lifecycle, with distinct immutable origins. Advance tokens require eligible verified payment in Phase 6. Eligible refunds use original attributable payment after withholding and previous adjustments. Rupee wallets, fractional entitlements and automatic price differences are excluded.
- **R09.** Authorized customers can initiate pay-later requests in Phase 7. Admin decisions remain subject to policy, capacity, deadlines, grace and restrictions. Auction authorization is a separate decision. Phase 7 also integrates the existing approved pay-now and eligible token/pass paths.
- **R16–R18.** Direct Billing sections, contextual procurement links, the owner-approved reference structure and visual approval of rendered samples apply to this checkpoint. Complete dashboard refinements and vendor PIN management remain Phase 9 deliverables.

### Phase 5 carried-forward observations

- **R06, R11 and R19.** Investigate the observed draft token purchase cancellation against the verified confirmation and quotation flows. Eligible unissued draft withdrawal must have no payable commitment, ledger entry, token or refund effect and must preserve audit history. Accepted and paid cancellation stays subject to the approved financial lifecycle.
- **R07, R13, R16 and R17.** Phase 6 adds the manual payment and UTR workflows and shared quotation/receipt branding. Historical documents retain their versioned branding or safe NTA fallback. Current settings apply to the appropriate new documents. Read-only views and finance-link capabilities use their approved access boundaries.
- **R11 and R16.** Phase 6 exposes actual available entitlements issued after eligible verified settlement. Unpaid accepted token purchases remain purchase history without an available entitlement.

### Phase 6 owner-approved presentation and navigation correction

- **R16.** Use dedicated pages for large directories, entity-specific workspaces, detailed histories and complex workflows. Use tabs for closely related sections and modals for small actions. Minimize unnecessary interactions rather than minimizing the number of pages. Use company IDs to scope Admin financial views. Provide a dedicated cross-company pending verification queue under Payments and company-specific Tokens and Payments workspaces with paginated records. Preserve isolated customer token history and pending purchases as separate views.
- **R08, R11, R12 and R17.** Show verified bank cash, allocated cash, verified and allocated TDS, and excess cash separately. Verified TDS remains bounded by outstanding value. Excess or unapplied TDS is excluded from cash, token and refund values. Future refund eligibility uses original attributable cash with verified TDS accounted for separately. Historical references and stored amounts remain immutable.
- **R17.** Apply shared historical financial branding. A snapshot with no usable custom asset uses the existing blue NTA badge for quotations, acknowledgments and receipts. Keep default-logo visual samples separate from deliberate branding-change and custom-logo verification samples. Phase 9C owns human-friendly financial document numbering.

### Phase 7 financial authorization checkpoint

- **R06, R08 and R09.** A current accepted procurement quotation may be funded by verified settlement, eligible Admin-approved pay-later or a single company entitlement. Quotation acceptance anchors the pay-later policy snapshot. Requests alone do not reserve credit or authorize service. The scheduler and Admin launch use the same transactional checks against the approved schedule and current financial state. A missed held schedule requires explicit rescheduling. Partial payment is still outstanding.
- **R08, R09 and R11.** One credit slot is released on verified settlement, with pending verification counting toward capacity. Already-funded auctions and live events retain operational rights while other company obligations are restricted. A post-launch reversal of an upfront payment restores the debt at its original due point. Reserved or consumed token funding needs separate reconciliation before reversal. A service token records one reservation and one consumption and cannot be used for a second quotation.
- **R14, R16 and R19.** Admin Pay-later directory and company pages use company IDs, with a separate pending queue. Approved deadlines and status are visible on accepted quotations and relevant procurement screens. Customer visibility is company-scoped and mutation requires an assigned active employee or active authorized billing contact. Operational invitation and scheduling notices to suppliers exclude financial reasons.
- **R16, R19, R20, R22 | 14 December 2026.** Automated verification owns business rules, financial calculations, database and historical integrity, authorization, concurrency, HTTP, Socket.IO, scheduled work, restart, financial documents and browser behavior as applicable. Map each requirement to executed evidence, show genuine gaps, and prepare screenshots from representative visual data. Owner acceptance concentrates on design and usability. Existing phase boundaries, clean Windows testing and the actual hosting-laptop capacity gate still apply.
- **R15, R19 and R20.** Phase 8 includes the approved bounded review of credential-input exposure in existing login, setup, registration, recovery and protected confirmation flows, after the Phase 7 commit. Preserve working password manager behavior and credential handling without mirroring typed secrets into HTML attributes or retaining them unnecessarily. New vendor PIN management remains Phase 9B.
- **R16.** Phase 9A separates operational Billing from administrative Settings in the Admin shell, with contextual vertical navigation in each workspace. Keep the existing forms, APIs, authorization and direct navigation. Phase 8 refunds should fit this architecture. Phase 9C retains the remaining shared layout and consistency work.
- **R16 and R17.** Use the owner-approved light surfaces across all portals. The application background is `#E1E6EB`, content surfaces are `#EBEEF2`, and input fields are `#E3E8ED`. Intentional navy branding and semantic states retain their roles. Printable PDFs retain their white-paper presentation. The Admin and buyer Billing overviews use coordinated responsive rows with full-width work queues and buyer activity. Preserve the sticky sidebars and reserve detailed semantic and vendor UI refinements for their approved phases.
- **R09, R16, R19 and R20, Phase 9B correction.** Use explicit persistent, manual-copy and synthetic QA modes. Verify company-specific pay-later settings with exact company IDs, including an explicit zero override and a null override that inherits global policy. Preserve existing financial history. Vendor account presentation and access to essential Pay-later controls are part of this correction. The company financial directory and token-history redesign remain in Phase 9C.
