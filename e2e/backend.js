// Starts the backend for the browser test. It never reads backend/.env.
// With E2E_MONGODB_URI it is the complete server with a real MongoDB on this computer.
// Without it, the same HTTP and WebSocket code runs with storage in memory.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { requireTestDatabase, TEST_DB } from './testDatabase.js';

const { E2E_MONGODB_URI, E2E_ADMIN_PASSWORD, E2E_DRIVER_PASSWORD } = process.env;

if (E2E_MONGODB_URI) {
  // Replaces every setting that could come from outside and lead to the real database.
  Object.assign(process.env, {
    MONGODB_URI: requireTestDatabase(E2E_MONGODB_URI),
    MONGODB_DB: TEST_DB,
    JWT_SECRET: randomBytes(32).toString('hex'),
    HOST: '127.0.0.1',
    SIM_SPEED: '1',
    SEED_ADMIN_PASSWORD: E2E_ADMIN_PASSWORD,
    SEED_DISPATCHER_PASSWORD: randomBytes(12).toString('hex'),
    SEED_DRIVER_PASSWORD: E2E_DRIVER_PASSWORD,
  });
  const { connectDb } = await import('../backend/src/db/connect.js');
  const { client, db } = await connectDb({ mongoUri: process.env.MONGODB_URI, mongoDb: TEST_DB });
  await db.dropDatabase(); // what the last run left behind
  await client.close();
  execFileSync(process.execPath, [fileURLToPath(new URL('../backend/scripts/seed.js', import.meta.url))], { stdio: 'inherit' });
  console.log(`Browser test: MongoDB, database ${TEST_DB}`);
  await import('../backend/src/server.js');
} else {
  console.log('Browser test: storage in memory');
  await import('./memoryServer.js');
}
