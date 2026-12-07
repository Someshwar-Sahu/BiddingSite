import { assertOptInAndOpenDb, seedDemoAuctionScenario } from './seed-helpers.js';

const db = assertOptInAndOpenDb(true);
try {
  console.log('⚡ Seeding Anti-Sniping Test Auction (< 2 minutes remaining)...');
  seedDemoAuctionScenario(db, 'sniping');
  console.log('✅ Anti-Sniping Critical State successfully seeded! (Remaining ~55s; Threshold 2m, Step +3m)');
} finally {
  db.close();
}
