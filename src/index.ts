import { loadEnv } from './env.js';
loadEnv();

import { initializeDatabase } from './db.js';
import { createAuctionServer } from './server.js';
import { bootstrapInitialAdmin } from './auth.js';

const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.APP_BASE_URL || `http://localhost:${PORT}`;

// 1. Initialize SQLite Database (persists to auction.db on disk)
const db = initializeDatabase(process.env.DATABASE_PATH || './auction.db');

// 2. First-boot admin bootstrap (only runs when 0 admins exist; never recreates on restarts)
const adminBoot = bootstrapInitialAdmin(db);

// 3. Start Server
const { httpServer } = createAuctionServer(db);

httpServer.listen({port: PORT, host: process.env.BIND_HOST}, () => {
  if (process.send) process.send({port: (httpServer.address() as import('node:net').AddressInfo).port});
  console.log('\n================================================================');
  console.log(`🚀 NexTrade Auctions (NTA) Enterprise Platform: ${BASE_URL}`);
  console.log('================================================================');
  if (adminBoot.created) {
    console.log(`🔐 Initial Superadmin created for ${adminBoot.email}`);
  } else if (adminBoot.needsSetup) {
    console.log(`🔐 First-Run Admin Setup required: ${BASE_URL}/admin/setup`);
  } else {
    console.log('Operational Status: Running (Data Guard Active)');
  }
  console.log(`   Admin Desk:       ${BASE_URL}/admin/login`);
  console.log(`   Buyer Portal:     ${BASE_URL}/customer/login`);
  console.log(`   Supplier Hub:     ${BASE_URL}/vendor/login`);
  console.log('================================================================\n');
});
