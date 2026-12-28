// Puts the starting ambulances, hospitals and signals in MongoDB. Run: npm run seed
// Safe to run again: it resets the seeded records and deletes nothing.

import { readConfig } from '../src/config.js';
import { buildSeedData } from '../src/core/seedData.js';
import { connectDb, ensureIndexes } from '../src/db/connect.js';
import { createAmbulanceRepository } from '../src/db/repositories/ambulances.js';
import { createHospitalRepository } from '../src/db/repositories/hospitals.js';
import { createSignalRepository } from '../src/db/repositories/signals.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

const SEED = 42;
let client;
try {
  const config = readConfig();
  const [graph, hospitalFile] = await Promise.all([
    loadGraph(),
    readDataFile('hospitals.json'),
  ]);
  const data = buildSeedData(graph, hospitalFile.hospitals, SEED);

  const connection = await connectDb(config);
  client = connection.client;
  await ensureIndexes(connection.db);
  await createHospitalRepository(connection.db).upsertMany(data.hospitals);
  await createAmbulanceRepository(connection.db).upsertMany(data.ambulances);
  await createSignalRepository(connection.db).upsertMany(data.signals);
  console.log(
    `Seeded ${data.ambulances.length} ambulances, ${data.hospitals.length} hospitals and ${data.signals.length} signals.`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
