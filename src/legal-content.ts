export const legalDocuments = {
  terms: {
    title:'NexTrade Auctions Terms and Conditions',
    version:'platform-terms-draft-2026-12-15',
    sections:[
      ['Platform and procurement', 'NexTrade provides corporate reverse-auction software and related hosting and operational services. The buyer and supplier remain responsible for their procurement contract, specifications, bids, vendor selection, orders, delivery, payment and disputes arising from their supply arrangement. Neither vendor turnout nor a bid at the buyer’s reserve is guaranteed. Unless confirmed platform failure prevents delivery of the service, the absence of bids or a reserve outcome does not itself entitle the buyer to cancellation relief.'],
      ['Accounts, authority and communications', 'Use accurate information and protect your credentials, recovery links and invitations. Company membership permits only the assigned access. Procurement responsibility and authority to accept a company fee or quotation are separate. Notify Operations of changes or suspected misuse. NexTrade uses account email and in-app messages for verification, invitations, operational notices and applicable commercial actions. Follow the application’s recorded state and the version of the applicable terms.'],
      ['Use and confidentiality', 'Use the service only for authorized procurement activity. Do not impersonate another user, bypass account or seat controls, disrupt an auction, misuse an invitation or finance link, or access another company’s records. Share confidential material only with authorized parties. Users remain responsible for the rights needed to submit their material. Confirmed access restrictions and security incidents may require operational review.'],
      ['Company fees and quotation acceptance', 'The agreed fee is expressed in INR per auction. The initial or revised fee requires mutual agreement. The agreed fee is protected for 30 elapsed days, followed by a 10-day revision window. A window with no proposal renews the existing fee. An open proposal retains its stated response deadline. A customer counteroffer has a seven-day response window. A failed negotiation may lead to a recorded suspension of new eligible cash or credit commitments. The applicable previously approved rights are preserved. A company agreement sets the rate. A separate accepted quotation defines the obligation, governing version and applicable tax disclosure.'],
      ['Payment, withholding and reconciliation', 'Use the current receiving instructions for the exact accepted quotation. Send the transfer reference and requested details for independent verification. A submitted reference or acknowledgment is separate from a verified receipt. Verified cash and verified tax withholding are recorded separately. A short payment can leave an outstanding balance, and excess or unallocated cash requires reconciliation. Transfers made against historical instructions require review. Keep finance links private and revoke compromised links. A finance link is scoped to one quotation and cannot accept a quotation, cancel an auction or request a refund.'],
      ['Pay-later and financial authorization', 'Where the company policy allows it, an authorized requester can apply for pay-later. Approval is subject to the configured capacity and applicable restrictions. The due date runs from quotation acceptance. An approved extension must be recorded. A qualifying timely transfer awaiting verification can receive its recorded grace period. Repeated submissions do not extend grace. Overdue obligations can prevent new commitments or unpaid starts. Already-funded auctions and active bidding keep their applicable rights. Paying, approval of specifications and authorization to start are separate.'],
      ['Schedule changes, cancellation and service interruptions', 'Dates are displayed in IST. Rescheduling and material specification changes follow the applicable approval path and may require renewed approval. The accepted quotation records the cancellation cutoff. Customer cancellation is subject to that cutoff and auction state. Late, live or concluded cancellation requires applicable Operations review and does not automatically relieve the fee. Confirmed NexTrade failure that prevents delivery can qualify for recorded relief. A temporary disruption that is resolved does not automatically qualify.'],
      ['Refunds, tokens and Auction Passes', 'Eligible cancellations can provide a bank refund or an Auction Pass according to the original settlement and the applicable policy. A refund is based on eligible original cash and applicable prior adjustments and withholding reconciliation. Operations handles any bank transfer outside NexTrade and records completion after the transfer. A purchased token originates in a verified purchase. An Auction Pass originates in eligible cancellation relief. Each covers one eligible auction. These entitlements are company service rights without expiry. They create no rupee balance or fee difference. Reservation, consumption, restoration, refund lock and exceptional unused-entitlement refund follow the recorded eligible lineage.'],
      ['Vendor participation', 'Use the authorized supplier identity and complete the applicable KYC. Enter only a permitted auction and review its specifications, reserve information disclosed to you, delivery and payment terms, schedule and minimum decrement. The system confirms valid bids and can extend an auction under its configured rules. One eligible seat per supplier and auction can bid. Secondary sessions remain read-only unless an eligible seat is claimed. Keep access and recovery credentials private. Completion or cancellation ends bidding.'],
      ['Support, amendments and historical records', 'Contact your verified NexTrade Operations representative for account, service or dispute assistance. Commercial versions are recorded with the applicable agreement or quotation. Earlier accepted commitments retain their recorded terms. A new version requires fresh assent where applicable. See the Privacy Policy for information handling. The operator’s public legal identity, formal contact channel, jurisdiction, liability wording, retention and refund service commitments require owner and qualified legal and accounting approval before commercial publication.'],
    ],
  },
  privacy: {
    title:'NexTrade Auctions Privacy Policy',
    version:'privacy-draft-2026-12-15',
    sections:[
      ['Information we handle', 'NexTrade handles account and company identity, work email and contact details, vendor KYC information, role and invitation records, procurement and bid records, payment references, financial evidence, audit events and session data. The application stores account credentials as hashes and uses scoped session and recovery records to control access.'],
      ['How information is used', 'The service uses this information to verify accounts and supplier access, run auctions, record bids and commercial approvals, reconcile transactions, deliver requested documents, secure accounts and preserve auditable operational history. Role, company, auction and assignment determine access to protected information.'],
      ['Delivery and hosting', 'Configured email infrastructure processes relevant recipients and messages for delivery. A deployment using an HTTPS tunnel such as Ngrok uses that infrastructure to carry public traffic to the application. Only authorized users, scoped link holders where applicable and authorized Operations personnel receive the corresponding application access. Share scoped links only with intended recipients.'],
      ['Retention, security and requests', 'Financial, audit and procurement records may need to be preserved after account deactivation. A formal retention schedule, privacy contact, operator identity and process for data-related requests require approval before publication. For an existing account or suspected compromise, contact your verified NexTrade Operations representative. Avoid sending passwords, PINs or unneeded financial details with a request.'],
    ],
  },
} as const;

export type LegalSection={title:string;paragraphs:readonly string[];subsections?:readonly LegalSection[];links?:readonly {label:string;href:string}[]};
export type LegalDocument={id:string;title:string;audience:string;version:string;status:'draft';effectiveDate:null;sections:readonly LegalSection[]};

const sharedConduct:LegalSection={
  title:'Confidentiality, appropriate use and security',
  paragraphs:['Use NexTrade only for authorized procurement activity. Protect your credentials, invitations and recovery links. Do not impersonate another user, bypass access controls, disrupt an auction or access another company’s private records.',
    'Share confidential material only with authorized recipients. Respect intellectual property rights and obtain the necessary permission to submit or use other parties’ material. Report suspected misuse to your verified NexTrade Operations representative.'],
};
const sharedSupport:LegalSection={
  title:'Support, disputes and terms publication',
  paragraphs:['Contact your verified NexTrade Operations representative for account access, service incidents or procurement platform assistance. Buyer and supplier remain responsible for resolving matters arising under their own supply contract.',
    'The operator’s legal identity, formal contact channel, governing law, dispute process and applicable liability wording remain subject to owner and professional review. This draft has no approved effective date. Publication and any applicable new-version acceptance require separate approval.'],
};

export const previousLegalDocuments:Record<'customer'|'vendor'|'privacy',LegalDocument>={
  customer:{
    id:'customer-terms',title:'Customer Terms and Conditions',audience:'Corporate buyers and their authorized representatives',
    version:'customer-terms-draft-2026-12-19',status:'draft',effectiveDate:null,
    sections:[
      {title:'Platform services and procurement responsibility',paragraphs:[
        'NexTrade provides reverse-auction software and related hosting and operational services. Your company determines the specifications, eligible suppliers, procurement terms, supplier selection and resulting orders. Buyers and suppliers remain responsible for delivery, payment and disputes arising under their supply contracts.',
        'Vendor participation or a bid at the buyer’s reserve price is not guaranteed. No bids or an unsatisfactory reserve outcome do not alone qualify for service-fee relief.']},
      {title:'Company membership and authority',paragraphs:[
        'Register with accurate company and employee information and verify the applicable email. Access depends on Operations approval, the company relationship and the assigned permissions. The company may view its permitted records. The responsible employee and authorized billing contacts have distinct responsibilities.',
        'Only authorized representatives may take the corresponding procurement or billing actions. Notify Operations of changes in employment, responsibility or authority. Protect account and activation credentials.']},
      {title:'Company fee agreement and revision',paragraphs:['The approved flat service fee is expressed in INR per auction. Initial and revised fees require mutual agreement. A company agreement establishes the applicable rate. An individual accepted quotation establishes its own obligation.'],
        subsections:[
          {title:'Protection and revision window',paragraphs:['The agreed fee is protected for 30 elapsed days, followed by a 10-day revision window. A window with no proposal renews the existing fee. An open proposal keeps its stated response deadline. A customer counteroffer has a seven-day response window.']},
          {title:'Unresolved negotiations',paragraphs:['Operations may record suspension of new eligible cash or credit commitments following the applicable failed-negotiation process. Previously authorized arrangements and eligible existing entitlements remain subject to their recorded rights.']},
        ]},
      {title:'Quotations, validity and acceptance',paragraphs:[
        'Review the active quotation version, exact amount, validity period, applicable service terms, cancellation cutoff and receiving instructions. A draft is not a payment request. An expired or superseded quotation cannot be newly accepted.',
        'Only an authorized billing contact may accept the applicable quotation. The recorded version and acceptance history govern that obligation. Accepted documents and their historical terms are retained.',
        'The current quotation format discloses that GST is not charged under the configured unregistered-provider status. A quotation is not a tax invoice or payment receipt. Confirm the applicable tax and invoice treatment with qualified advisers before commercial publication.']},
      {title:'Payment submission and reconciliation',paragraphs:[
        'Use the current receiving instructions for the accepted quotation. Submit the bank transfer reference (UTR) and requested details for independent verification. Acknowledgment reports a claim, and a verified receipt records confirmed payment.',
        'Verified bank cash and verified tax withholding (TDS) are recorded separately. Partial settlement can leave an outstanding balance. Excess or unallocated cash and transfers using historical instructions require manual reconciliation. Corrections retain their applicable audit history.',
        'A finance link is scoped to one quotation and may expire or be revoked. Share it only with the intended payer. It cannot accept a quotation, cancel an auction or request a refund.']},
      {title:'Purchased tokens and Auction Passes',paragraphs:[
        'A standalone token purchase quotation states the quantity of whole tokens and their unit price. Tokens become eligible only after the applicable verified settlement. An Auction Pass originates in eligible cancellation relief. Each eligible entitlement covers one auction.',
        'These company service entitlements have no expiry and do not create a monetary wallet or a price difference when the company rate changes. Reservation assigns an entitlement to an eligible event. Consumption records its use. Restoration returns the original eligible entitlement, and a refund lock prevents competing use.',
        'Any eligible refund of an unused entitlement is based on the original attributable verified acquisition value, applicable cash component and adjustments, rather than the prevailing company fee.']},
      {title:'Pay-later, deadlines and launch authorization',paragraphs:[
        'An authorized requester may apply for deferred payment when the applicable company policy permits it. Approval is subject to capacity and restrictions. Each unpaid authorized obligation occupies an applicable slot. The deadline runs from quotation acceptance according to the recorded policy and any approved extension.',
        'A qualifying timely transfer awaiting verification may receive the recorded grace period. Repeated submissions do not restart grace. Overdue obligations can restrict new commitments or unpaid starts. Previously funded events and live bidding retain their applicable rights.',
        'Financial authorization and operational specification approval are independent prerequisites. A held event that misses its approved start needs an approved future schedule before launch. Repayment of overdue obligations and eligible refund requests remain available. Any independent account or security restriction continues to apply.']},
      {title:'Scheduling, cancellation and service interruptions',paragraphs:[
        'Review the approved auction schedule in IST and the specifications. Material changes can require renewed approval. The accepted quotation records the cancellation cutoff. Buyer-initiated cancellation is subject to auction state and this cutoff.',
        'Late, live and concluded cancellation may require Operations review and does not automatically relieve the service fee. Genuine confirmed NexTrade failure preventing service delivery may qualify for recorded relief. A resolved interruption does not automatically qualify.']},
      {title:'Refund eligibility and completion',paragraphs:[
        'Eligible cancellation relief follows the original settlement and recorded policy. An available choice may include a bank refund or an Auction Pass. A cash refund is determined using eligible original received cash, verified withholding and prior adjustments. Unpaid obligations or unsupported amounts do not create refundable cash.',
        'Operations arranges manual bank transfers outside the platform and records completion with verified outgoing evidence. Approval alone does not establish that money has been transferred. Review the refund record and receipt for the actual outcome.']},
      sharedConduct,sharedSupport,
    ],
  },
  vendor:{
    id:'vendor-terms',title:'Vendor Terms and Conditions',audience:'Invited suppliers and their authorized representatives',
    version:'vendor-terms-draft-2026-12-19',status:'draft',effectiveDate:null,
    sections:[
      {title:'Supplier registration and eligibility',paragraphs:[
        'Provide accurate supplier information and complete the applicable email verification, KYC, PIN activation and Operations approval. Access may be restricted if approval is revoked or identity and security requirements are not met.',
        'Use the supplier identity authorized for the relevant auction. Invitations are scoped to their event and supplier. An invitation may expire or be revoked. Sharing an invitation does not confer permission to another supplier.']},
      {title:'Account and credential protection',paragraphs:[
        'Keep your PIN, invitation and recovery credentials private. Use Account & security for PIN changes and applicable verified recovery email settings. Use the supported recovery flow or contact Operations if access is lost.',
        'Credential changes can invalidate previous sessions and release their bidding seats. Use your current authenticated session and respect the resulting access state.']},
      {title:'Auction participation and bidding validity',paragraphs:['Review the lot specifications, delivery and payment terms, disclosed ceiling or permitted bid amount, minimum decrement and schedule before placing a bid. The buyer determines the procurement requirements. Use only the displayed, authorized bidding controls.'],
        subsections:[
          {title:'Bid limits and decrement',paragraphs:['The first bid must satisfy the applicable starting limit. Subsequent bids must satisfy the current server-authorized amount and required decrement. Bids must be positive and valid for the selected lot. A bid is recorded only when accepted by the server.']},
          {title:'Auction timing and extensions',paragraphs:['Follow the server-confirmed auction state and countdown. Eligible late bids may extend the event according to its configured rules. Conclusion or cancellation ends bidding.']},
        ]},
      {title:'Exclusive bidding seats and reconnecting',paragraphs:[
        'One eligible session can hold the supplier’s active bidding seat for a particular auction. Secondary sessions remain read-only unless a seat becomes available and is legitimately claimed.',
        'A temporary disconnect may preserve the seat while the eligible session reconnects. Wait for the server to confirm access and the current auction state before resuming bidding. Sign out when you intend to release your session.']},
      {title:'Procurement outcomes and supplier responsibilities',paragraphs:[
        'NexTrade provides auction software and facilitation. The buyer and supplier determine their procurement contract, resulting order, delivery, payment and compliance responsibilities. Participation, bid position or an auction result does not establish a supply contract with NexTrade.',
        'Use authorized history and downloadable reports where available. Follow the procurement terms agreed with the buyer. Contact that buyer for questions concerning the underlying purchase or supply arrangement.']},
      sharedConduct,
      {title:'Restricted access and technical interruptions',paragraphs:[
        'Supplier access and invitations may be revoked through the applicable Operations review or security process. Do not circumvent account restrictions or use competing sessions to bypass seat controls.',
        'If connection or technical problems occur, check the current authorized auction state and contact Operations when needed. A locally displayed or attempted bid is not confirmation that it was accepted.']},
      sharedSupport,
    ],
  },
  privacy:{
    id:'privacy-policy',title:'Privacy Policy',audience:'Customers, suppliers and platform administrators',
    version:'privacy-draft-2026-12-19',status:'draft',effectiveDate:null,
    sections:[
      {title:'Information processed by role',paragraphs:['NexTrade processes account identity, contact details, role and access information for account security, correspondence and authorized service delivery.'],
        subsections:[
          {title:'Customers and employees',paragraphs:['Company registration, employee membership, responsibility, designated billing contacts, tender specifications, auction records, fee and quotation acceptance, payment references, verified cash and withholding, and financial adjustment and refund history.']},
          {title:'Suppliers',paragraphs:['Supplier registration and KYC information, invitations, eligibility and approval status, account and recovery information, procurement participation, bids, session and bidding seat history as implemented, and authorized reports.']},
          {title:'Operations and common account records',paragraphs:['Administrative configurations, protected action and audit records, account security events, notification and email delivery information, and session identifiers. Credentials are handled using the application’s credential hashing and authorization mechanisms.']},
        ]},
      {title:'Purposes and communications',paragraphs:['Information supports verification, account access, tender and auction administration, recorded bidding, commercial reconciliation, document downloads, support, security and accountability. Relevant in-app notices and email workflows communicate account, procurement and applicable commercial events.']},
      {title:'Access, storage and disclosure',paragraphs:['The deployment stores its application records in its configured database and related document storage. Access depends on the authenticated role, company and assigned responsibilities or the authorized purpose of an invitation or finance link. Configured SMTP providers process email recipients and message content for delivery. A deployment using Ngrok also uses its tunnel infrastructure for public HTTPS access.',
        'Keep restricted links and documents confidential. A link holder may have the specific permitted access represented by that link. The applicable data disclosure and hosting arrangements must be confirmed before commercial publication.']},
      {title:'Retention, user requests and contact',paragraphs:['Historical procurement, financial and audit records may need to remain available after account deactivation. The final retention schedule, lawful disclosure rules, privacy contact and data-request procedure require owner and professional approval.',
        'Contact your verified NexTrade Operations representative for account correction, a suspected compromise or a data-related request. Do not send passwords, PINs or unnecessary sensitive information. A specific data deletion or retention guarantee is not established by this draft.']},
    ],
  },
};

import {currentLegalDocuments} from './legal-agreements.js';
export {currentLegalDocuments};

export function findLegalDocument(version:string) {
  return [...Object.values(legalDocuments),...Object.values(previousLegalDocuments),...Object.values(currentLegalDocuments)]
    .find(document=>document.version===version);
}
