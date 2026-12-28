// Puts the starting ambulances and hospitals in MongoDB. Run: npm run seed
// Safe to run again: it resets the seeded records and deletes nothing.

import { readConfig } from '../src/config.js';
import { buildSeedData } from '../src/core/seedData.js';
import { connectDb, ensureIndexes } from '../src/db/connect.js';
import { createAmbulanceRepository } from '../src/db/repositories/ambulances.js';
import { createHospitalRepository } from '../src/db/repositories/hospitals.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

const SEED = 42;
let client;
try {
  const config = readConfig();
  const [graph, hospitalFile, patrol] = await Promise.all([
    loadGraph(),
    readDataFile('hospitals.json'),
    readDataFile('patrolPath.json'),
  ]);
  const data = buildSeedData(graph, hospitalFile.hospitals, patrol.edgeIds, SEED);

  const connection = await connectDb(config);
  client = connection.client;
  await ensureIndexes(connection.db);
  await createHospitalRepository(connection.db).upsertMany(data.hospitals);
  await createAmbulanceRepository(connection.db).upsertMany(data.ambulances);
  console.log(`Seeded ${data.ambulances.length} ambulances and ${data.hospitals.length} hospitals.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
