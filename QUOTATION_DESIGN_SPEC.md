# NexTrade service quotation design

Approved Phase 5 deliverable. The owner’s `Quotation - Tele Service (FLP Camera Reparing).pdf` informed the organization of information. Use original NexTrade branding, issuer data, tax treatment, terms and contact details. The repair document supplies no commercial terms, identifiers, warranty, signatures or tax rates for NexTrade.

| Section | Required content |
|---|---|
| A. Branded header | Original navy-and-white NexTrade identity, configured logo and trading name, actual legal provider and constitution, business correspondence address and contact, and a clear **Service Quotation** heading. An individual provider must be identified accurately. |
| B. Metadata | Unique reference, version, tender or auction reference, status, issue date and valid-until date in unambiguous IST. Mark drafts **DRAFT — PENDING ACCEPTANCE**. Superseded and expired quotations must clearly show that payment is unavailable. |
| C. Customer | Use the separate company billing profile for legal name, billing address, applicable GSTIN, billing contact and relevant details. Include the assigned procurement contact where appropriate. |
| D. Service line | Use a structured table with serial number, actual service description, quantity, unit, unit rate and extended amount. The usual line is one flat **Reverse Auction Platform & Hosting Service Fee** per auction. Procurement lot count, reserve and vendor bids do not determine service revenue. |
| E. Financial summary | Show subtotal, applicable legitimate tax treatment, total payable and amount in words where appropriate. Calculate exactly in integer paise. The currently approved individual provider is unregistered for GST and does not charge GST, subject to professional accounting review. GST registration status is distinct from exemption, zero-rating and activation of tax charging. A service quotation does not constitute a GST tax invoice. |
| F. Terms | Show the actual service scope, validity, payment and authorization conditions, cancellation and rescheduling policy, applicable terms and version. Use approved NexTrade policy and the terms captured for the specific version. |
| G. Payment instructions | Option B applies to documents and server authorization. Draft and awaiting-acceptance documents omit bank instructions, usable finance links, payment submission and invitations to transfer funds. Accepted versions may use their applicable versioned instructions when authorized by the lifecycle. Phase 6 integrates secure finance links and rotation. Historical instructions must come from frozen evidence. |
| H. Footer | Prepared-by or configured authorized signatory and designation where applicable, actual contact and correspondence address, page number when needed, and wording distinguishing the quotation from a receipt and tax invoice. Use no fabricated signatures or certifications. |

Use A4, readable corporate typography, consistent alignment and margins, a clear financial hierarchy, and stable filenames and version references. Long addresses, terms and multi-page content must wrap and paginate without clipping or overlap. Phase 5 delivers a professionally usable PDF. Phase 9 handles refinement.

## Versions and acceptance

Phase 3 manages issuer and customer profiles, immutable logo references, protected bank versions and settings. Phase 5 implements draft and accepted documents and freezes issuer/customer identity, address, tax status, logo, signatory, service amount, terms, policy and version data. Associate bank instructions with the authorized acceptance and applicable bank version. Capture draft refresh as an explicit workflow. Phase 6 implements payment instructions and payment documents, Phase 9 refines presentation and exports, and Phase 10 verifies authorization, accuracy and historical integrity.

Phase 5 automation must validate extracted PDF text and monetary amounts, stable identifiers, IST, issuer/customer separation, long-content pagination, bank-free drafts, historical regeneration after profile/logo changes, supersession and expiry. Owner acceptance reviews real A4 samples for accurate content, branding, readable layout and applicable access and payment states. Use synthetic profiles and instructions during QA.
