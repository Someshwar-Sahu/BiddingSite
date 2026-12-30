// Planning values only. Set the verified fields after DNS and delivery checks.
export const site = {
  proposedDomain:'nextradeauctions.co.in',
};

export const pages:Record<string,{title:string;intro:string;items:[string,string][]}>={
  '/about':{title:'About NexTrade Auctions',intro:'NexTrade Auctions brings the commercial terms, invited bidders and bid history of a business auction into one place.',items:[
    ['What we do','NexTrade helps teams run invitation-based auctions. Each event has a defined bidding window, a set of lots and a record of accepted bids. The same company can organise purchases and sales in separate events.'],
    ['For the organising team','Define the lots and commercial terms, review the schedule and follow bidding. Your team decides whether to accept an offer.'],
    ['For invited bidders','Read the requirements before entering the room. Submit offers against the same lot specification as the other participants.'],
    ['For reviewers','Compare the final offers with the reserve. A lot can close without a bid or below the required standard.']
  ]},
  '/purchase-auctions':{title:'Purchase auctions',intro:'A buyer invites suppliers to compete for a purchase. In this reverse auction the lowest valid offer leads.',items:[
    ['Starting ceiling','With an opening ceiling of ₹1,000 per unit, the first offer must be ₹1,000 or less.'],
    ['Bid decrement','With a ₹50 step in price and rank mode, a competing offer after ₹1,000 must be ₹950 or less.'],
    ['Reserve and L1','A bid of ₹900 meets a ₹950 reserve. L1 identifies the lowest bidder. The buyer still decides whether to place an order.']
  ]},
  '/sale-auctions':{title:'Sale auctions',intro:'In a forward auction, a seller invites buyers to compete and the highest valid offer leads.',items:[
    ['Starting floor','With an opening floor of ₹1,000 per unit, the first offer must be ₹1,000 or more.'],
    ['Bid increment','With a ₹50 step in price and rank mode, a competing offer after ₹1,000 must be ₹1,050 or more.'],
    ['Reserve and H1','A bid of ₹1,100 meets a ₹1,050 reserve. H1 identifies the highest bidder. The seller decides whether to accept the offer.']
  ]},
  '/how-it-works':{title:'How it works',intro:'An auction starts with comparable requirements and ends with a decision by the organising team.',items:[
    ['Prepare the lots','Describe each item, quantity and unit. Agree on the starting price, reserve, bid step and delivery terms.'],
    ['Review and invite','Check the specification and schedule. Invite the intended bidders and give them time to review the terms.'],
    ['Follow the auction','Compare accepted offers as bidding progresses. Check the current closing time for any extensions.'],
    ['Review the results','Check reserve status, leading offers and bid history before making an award decision.']
  ]},
  '/features':{title:'Platform features',intro:'Follow the same event from its initial specification to the final bid record.',items:[
    ['Lot specifications','Enter lots individually or import them from a CSV template for the chosen auction type.'],
    ['Bid visibility','Price and rank mode shows the leading price. Rank-only mode lets a bidder see their own standing while competing prices stay hidden.'],
    ['Live observation','Authorised observers can follow bidding without placing offers. What they see depends on their access.'],
    ['Reports','Review lot rankings, reserve outcomes and recorded bids. Bidder copies omit competing prices and identities.']
  ]},
  '/industries':{title:'Example auction lots',intro:'These examples illustrate how different requirements can be specified. They are hypothetical scenarios.',items:[
    ['Manufacturing','For steel procurement, specify grade, dimensions, quantity in tonnes and the delivery location.'],
    ['Packaging','For cartons, define board strength, size, print requirements and pricing per thousand units.'],
    ['Surplus materials','For a sale demonstration, group surplus stock by condition and unit of measure. Specify collection terms before bidding.']
  ]},
  '/faq':{title:'Common questions',intro:'A quick guide for organisers and invited bidders.',items:[
    ['Which sign-in should I use?','Choose Customer if you organise auctions. Choose Bidder if you have been invited to submit prices.'],
    ['What do L1 and H1 mean?','L1 is the lowest valid offer in a purchase auction. H1 is the highest valid offer in a sale auction.'],
    ['Does the leading bidder automatically win?','No. The organiser reviews the result before accepting any offer.'],
    ['What if my invitation has expired?','Ask the organiser for a current invitation. Keep your access link and PIN private.']
  ]},
  '/terms':{title:'Terms of use',intro:'Review the commercial terms for your specific event before submitting any bid.',items:[
    ['Website examples','The sample bids and brochure illustrate how auctions work. They are not offers to buy or sell, quotes for services or promises of savings.'],
    ['Demo requests','Provide accurate contact information that you are authorised to share. An enquiry does not create an auction, an account or a commercial agreement.'],
    ['Authorised access','Use the account assigned to you. Keep invitations, sign-in codes and PINs private.'],
    ['Before bidding','Check the unit, quantity, delivery terms, bid direction and amount. Ask the organiser about unclear requirements before submitting.'],
    ['Confidentiality','Keep bidder identities, commercial terms, invitation links and reports within the authorised team. Do not use the public enquiry form to transmit confidential auction details.'],
    ['After close','A price ranking records the bidding result. Follow the organiser’s instructions for the award decision.']
  ]}
};
