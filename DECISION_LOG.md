# Billing decisions · 8 December 2026

| Item | Status | Decision or proposal | IDs |
| --- | --- | --- | --- |
| v2 decisions | Owner-approved in v2 | All clauses marked AGREED remain effective. | R00–R22 |
| Source access | Owner-approved | Agent may run read-only file inspection. Owner runs testing and other execution per master prompt. | R01, R22 |
| Contact designation | Asked, pending | Record company confirmation, then use PIN-protected Admin designation. Recovery uses the same confirmation. Alternative is explicit in-app acknowledgment. | R02–R04, R14–R15 |
| UTR and finance links | Asked, pending | Assignee and active selected contacts can submit/correct claims and rotate links. Finance capability submits a claim only. Alternative is assignee-only rotation. | R03, R07, R13 |
| Subsequent discussion | Pending | Individual refund/pass/cancel authority and unavailable assignee. Fee and quote overrides. Protection and response boundaries. Credit verification grace and payment reversal due date. Late credit and refund reconciliation. Legal settings and review. Consolidate and ask in later groups of two to three. | R03–R13, R17–R18 |

Owner responses and final approval will be recorded verbatim with the date and affected IDs.

## Owner confirmation · 8 December 2026

- **Approved, R02–R04, R14–R15.** Admin verifies designation with a company representative outside the application and selects active same-company contacts under Security PIN with audit. No mandatory in-app acknowledgment. Individually notify selected users. Any one eligible contact can respond. Replacement follows the same process. Preserve company-email management rights separately.
- **Approved, R03, R07, R13.** Assignee and active authorized billing contacts may submit references, correct rejected claims, report suspicious submissions, revoke and replace finance links. Other members have permitted views. Only Admin verifies incoming funds. This authority does not imply changes to others' procurement records. Earlier pending rows above are superseded by these confirmations.
- **Approved, P0-02 and P0-04–P0-09.** Membership by explicit immutable company selection, private advisory matching, India business display time, original tender submission approval, material revision reapproval and assignment-scoped mutations. Implementation scope remains subject to Phase 0A approval.
- **Approved, P0-01.** Signed-in customer access to observer screens, APIs and sockets is bound to the current organization. A customer from another organization cannot fall back to an external observer link. Intentional signed-out sharing remains available with a valid auction-specific, expiring, revocable credential. Forwarding risk in a signed-out context is accepted. Preserve authorized Admin and vendor access. Customer sessions must match current active membership, including access revalidation and account switching.
- **Approved, P0-07.** If the approved start has passed by conversion, require a new future schedule and buyer approval. Preserve duration and authorized post-conversion controls. Apply the same missed-start principle to future Billing Hold. Implementation belongs to 0A.3.
- **Approved scope.** 0A.1 only is authorized for implementation. Owner must create the feature branch before application edits. Registration follows in 0A.2 under separate approval.
- **0A.1 owner follow-up.** Preserve separate authenticated and external observer paths. Clarify and expose the existing Admin sharing workflow, repair individual unread UI synchronization, and defer countdown presentation to 0A.4. Existing external observer authorization policy is unchanged.
- **0A.1 final approval.** Owner accepted all automated and manual verification. Stage and commit only reviewed checkpoint files. Preserve the ignored test tree and QA evidence locally. 0A.2 is authorized upon confirmation of that commit. No additional scope approval is required for 0A.2.

- **8 December 2026, 0A.2 manual review.** Owner withheld acceptance. The owner rejected the UI quality, could attempt only 18 of 22 considered checks, reported no suitable employee directory and observed an empty queue after a public receipt. That observation is unresolved. Owner approved a redesigned directory, review workspace and branded signup/status pages.
- **Approved, supersedes password-after-approval for public registrations.** Password chosen at signup. Both email ownership and Admin approval are required. Limited password-authenticated status access is permitted before approval and after rejection. Direct invites and legacy passwordless requests retain secure email-based activation. Company-email management and financial authority remain separate.
- **Approved, employee lifecycle.** Admin can deactivate and reactivate with reason, actor and timestamp. Normal use first resolves outstanding responsibility. Emergency deactivation revokes access without transfer, preserves work and exposes it to Admin. Current authorship identifies some work but cannot support full transfers. Block normal deactivation rather than simulating transfer. Phase 2 owns assignment, reassignment history and targeted routing.

- **9 December 2026, 0A.2 manual refinement.** Owner clarified that unassigned company work must not block every employee. Protect attributable open work and preserve company oversight where unassigned work remains. Keep emergency revocation and employee history. Owner requested a compact directory and the existing searchable selector as an overlay. Automated evidence from the preceding build is retained, and manual acceptance is still pending.

- **0A.2 final UI review.** Collections that grow with use must start with a bounded summary and provide access to the complete collection through pagination or an appropriately bounded detail view. Preserve all historical records. Carry this presentation principle into later billing and procurement work. Final 0A.2 acceptance depends on the targeted UI verification and owner review.

- **0A.2 final owner approval.** Accepted stage `phase0a2-manual-corrections-MTbJhC` after all nine named automated checks exited 0 and all eight manual checks passed with no observations. Preserve historical evidence and the existing test ignore policy. The owner authorized 0A.3 after confirmation of the 0A.2 commit on `feature/billing-system`.

- **0A.3 entry.** The owner confirmed commit `3756df0`. A submitted tender approves its initial buyer specification revision, Admin operational review requires an explicit current-revision action, and material changes invalidate both prior decisions. The start must remain future through conversion. These are independent of later financial authorization. Existing post-conversion operations and Phase 2 ownership scope remain as approved.

- **0A.3 UI review.** Equivalent company-selection flows should reuse the established searchable picker where appropriate and preserve each workflow's own authorization and selection rules. Builder retains its initial selection and edit lock; registration still requires explicit selection. This refinement also addresses the wizard connector and amendment presentation. Owner manual acceptance remains pending.


- **9 December 2026, 0A.3 final amendment review.** The owner requested explicit review and confirmation of actual proposed changes, bounded customer history and record-specific notification links. Preserve recorded history and disclose unavailable details. Ordinary rescheduling requires a future start at submission and approval, preservation of duration and stale-change protection. No minimum scheduling notice was approved. The existing cancellation cutoff is independent. ALL includes concluded auctions. Checkpoint acceptance stays open pending owner verification.


- **9 December 2026, 0A.3 acceptance.** The owner accepted checkpoint closure after the final verified stage `phase0a3-amendments-7uQdab`. The owner authorized 0A.4 after the successful 0A.3 feature-branch commit is reported. The existing Builder edit workflow is accepted for now. Defer a dedicated or appropriately structured Admin Edit Auction interface to Phase 9 and verify it in Phase 10.


- **9 December 2026, 0A.4 entry.** Owner confirmed 0A.3 commit `7e8f846`. Apply the previously approved input, IST and countdown corrections. Preserve documented omission defaults for legacy API callers, strict validation of supplied values, and the existing authority for transitions and extensions. No new business rules or billing implementation.

- **10 December 2026, 0A.4 final date input refinement.** Owner requested an unambiguous primary scheduling control after the 15-check automated pass. Scheduling controls must explicitly present the intended date, time and timezone. Apply the same design principle to future applicable billing inputs. Preserve exact hidden precision on unchanged edits and use minute-level precision for actual user changes. Billing remains gated.


- **10 December 2026, 0A.4 acceptance.** Owner accepted all automated checkpoints and all eight manual checks, with no observations. All preliminary checkpoints are approved. Phase 1 Billing Foundation is authorized after the owner confirms the 0A.4 feature-branch commit. The dedicated Admin Edit Auction interface remains deferred to Phase 9.


- **10 December 2026, Phase 1 entry.** The owner confirmed 0A.4 commit `95cad29`. Proceed with the approved Billing Foundation scope. No financial launch gate, payment workflow or billing UI is enabled by the foundation. The dedicated Admin Edit Auction interface remains deferred to Phase 9.


- **10 December 2026, quotation supplement.** The owner approved an original NexTrade service quotation and Admin-managed issuer and organization billing profiles. The reference quotation informs content fields. NexTrade uses its own branding, identity, tax treatment and commercial terms. The issuer profile records actual legal and tax status. A GSTIN entry alone cannot activate GST. The customer billing profile remains organization-scoped and separate from procurement and employee data.
- **Approved Option B and document history.** Eligible authorized payment instructions become available only after acceptance. Drafts and versions awaiting acceptance omit bank details and offer no payment submission or finance link. Invalid versions are nonpayable. Previously accepted instructions may remain visible as historical to authorized readers. Issuance and acceptance retain immutable document data and applicable versioned bank instructions. Updated profiles affect subsequent documents. Keep the approved bank rotation and stale-transfer reconciliation rules.
- **Phase 1 acceptance.** The owner accepted the existing Billing Foundation on `phase1-billing-LBfiUD`, reporting all 11 automated checks passed. Acceptance was supplied at phase level. No individual manual check outcomes were supplied. A focused review found the quotation supplement fits later additive migrations. Phase 2 is authorized after the owner confirms the Phase 1 feature-branch commit.


- **Phase 2 entry.** The owner confirmed the accepted Phase 1 checkpoint `2bc1294`. Implement the approved responsibility model and notification audiences. The approved quotation roadmap and Phase 3 billing-contact and settings scope remain in place.

- **Approved, Phase 2 manual follow-up.** One integrated picker replaces the separate employee query and native dropdown. The existing filter was case-insensitive, but it always retained the selected employee in the options and required a second control to commit selection. Company selection uses the same compact control, with ID and GSTIN as secondary identity. Fresh direct creation requires explicit company selection. Preserve existing edit and tender ownership.
- **Approved, auction references.** Direct creation and approved tender conversion share server-side transactional allocation. The direct API returns the created reference and disregards a caller-supplied preview ID. Current application callers only used the preview in the Builder. Demo and QA fixtures can still seed explicit identities through their separate database tooling. No historical identifier or URL changes. Failed creates and discarded forms have no reservation.
- **Approved, search standard.** Future billing interfaces use the shared components. Legacy search standardization belongs to Phase 9. Phase 3 remains separately gated.

- **Phase 2 acceptance and Phase 3 entry.** The owner accepted build `phase2-responsibility-BRaJ8C` after the automated success marker and all 10 manual checks passed. Phase 3 is authorized once the owner confirms the Phase 2 checkpoint commit on `feature/billing-system`. The existing local regression test and QA ignore policy remains in force.

- **Phase 3 entry.** The owner confirmed commit bbff489. The approved Phase 5 quotation layout is preserved in [QUOTATION_DESIGN_SPEC.md](QUOTATION_DESIGN_SPEC.md). PIN state belongs to the authenticated Admin account. The existing single-Admin setup remains in use. Password-confirmed reset can replace the PIN during an active lockout while preserving its deadline. Removing the last designated contact leaves the company without authorized contacts until an Admin verifies and confirms a replacement with the PIN. Procurement responsibility and company email do not confer billing authority.

- **Phase 3 manual follow-up.** The owner reported all 13 automated checks passed on phase3-settings-Prge5I. Phase 3 stays open for the approved logo, branding, billing profile and audit refinements. The old validator imposed format, size, dimensions, bit depth and interlace restrictions. The actual cause for the owner’s specific upload remains unconfirmed. Organization records contain name, GSTIN, email and telephone. The delivery address and employee/applicant name are separate data and do not qualify as billing defaults. A partial billing profile can be saved with unavailable optional information, while future document issuance validates completeness.

- **Phase 3 acceptance and Phase 4 entry.** The owner accepted `phase3-corrections-VHolac` after all 14 final automated checks and all 18 manual checks passed. Phase 4 is authorized after the owner confirms the Phase 3 commit. Preserve the existing ignored test tree, QA evidence, pinned dependencies and quotation specification. Clean lockfile-based Windows and intended-production native dependency and extracted startup verification are mandatory in Phase 10.
