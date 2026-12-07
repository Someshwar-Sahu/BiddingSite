import { assertOptInAndOpenDb, cleanDemoAuctionData, DEMO_AUCTION_ID } from './seed-helpers.js';

const db = assertOptInAndOpenDb(false);
try {
  console.log(`🧹 Cleaning test auction data for ${DEMO_AUCTION_ID}...`);
  const { auctionsRemoved, demoEntitiesRemoved } = cleanDemoAuctionData(db);
  console.log(
    `✅ Demo cleanup complete. Auctions removed: ${auctionsRemoved}, unreferenced demo records removed: ${demoEntitiesRemoved}`
  );
} finally {
  db.close();
}
