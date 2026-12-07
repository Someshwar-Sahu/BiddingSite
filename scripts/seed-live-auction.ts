import { assertOptInAndOpenDb, seedDemoAuctionScenario } from './seed-helpers.js';

const db = assertOptInAndOpenDb(true);
try {
  console.log('🚀 Seeding Active LIVE Reverse Auction for Testing...');
  seedDemoAuctionScenario(db, 'live');
  console.log('✅ Live Reverse Auction successfully seeded! (Expires in ~35 minutes)');
} finally {
  db.close();
}
