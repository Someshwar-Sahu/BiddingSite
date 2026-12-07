import { assertOptInAndOpenDb, seedDemoAuctionScenario } from './seed-helpers.js';

const db = assertOptInAndOpenDb(true);
try {
  console.log('⏳ Seeding SCHEDULED Reverse Auction for Waiting Room Auto-Activation Testing...');
  seedDemoAuctionScenario(db, 'waiting');
  console.log('✅ Waiting Room Reverse Auction successfully seeded! (Opens in ~25 seconds)');
} finally {
  db.close();
}
