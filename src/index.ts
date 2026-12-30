import { loadEnv } from './env.js';
if(!process.env.NEXTRADE_INSTANCE_ID) loadEnv();

import { initializeDatabase } from './db.js';
import { configureSale } from './auction-lifecycle.js';
import {adminConfig} from './admin-boundary.js';
import { createAuctionServer } from './server.js';
import { bootstrapInitialAdmin } from './auth.js';
import { readRuntimeConfig } from './runtime-config.js';

const {port:PORT,base:BASE_URL,database,host}=readRuntimeConfig();
const admin=adminConfig();
const adminBase=admin?.origin||BASE_URL;

// 1. Initialize SQLite Database (persists to auction.db on disk)
const db = initializeDatabase(database);
configureSale(db,process.env.SALE_AUCTIONS_ENABLED);
if(process.env.NEXTRADE_INSTANCE_ID) db.pragma('application_id = 0x4e585354');

// 2. First-boot admin bootstrap (only runs when 0 admins exist; never recreates on restarts)
const adminBoot = bootstrapInitialAdmin(db);

// 3. Start Server
const { httpServer,io,adminServer } = createAuctionServer(db,undefined,admin);

let stopping=false;
function shutdown() {
  if (stopping) return;
  stopping=true;
  httpServer.closeIdleConnections();
  void io.close(()=>{
    db.close();
    if (process.connected) process.disconnect?.();
  });
}
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
if (process.send) {
  process.on('disconnect',shutdown);
  process.on('message',message=>{if (message==='nextrade-shutdown') shutdown();});
}

function listenPublic(){
httpServer.listen({port: PORT, host:host||'127.0.0.1'}, () => {
  if (process.connected && process.send) process.send({port: (httpServer.address() as import('node:net').AddressInfo).port});
  console.log('\n================================================================');
  console.log(`🚀 NexTrade Auctions (NTA) Enterprise Platform: ${BASE_URL}`);
  console.log('================================================================');
  if (adminBoot.created) {
    console.log('Initial Superadmin created.');
  } else if (adminBoot.needsSetup) {
    console.log(`🔐 First-Run Admin Setup required: ${adminBase}/admin/setup`);
  } else {
    console.log('Operational Status: Running (Data Guard Active)');
  }
  console.log(`   Admin Desk:       ${adminBase}/admin/login`);
  console.log(`   Buyer Portal:     ${BASE_URL}/customer/login`);
  console.log(`   Supplier Hub:     ${BASE_URL}/vendor/login`);
  console.log('================================================================\n');
});
}
if(adminServer && admin)adminServer.listen(admin.port,'127.0.0.1',listenPublic);
else listenPublic();
