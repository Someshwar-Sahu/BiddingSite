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
