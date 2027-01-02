// Puts the starting users, ambulances, hospitals and signals in MongoDB. Run: npm run seed
// Safe to run again: it resets the seeded records and deletes nothing.

import { DEFAULT_AREA } from '../src/areas/geometry.js';
import { hashPassword } from '../src/auth/passwords.js';
import { readConfig } from '../src/config.js';
import { accountsToSeed, buildSeedData } from '../src/core/seedData.js';
import { claimDatabase } from '../src/db/databaseKind.js';
import { connectDb, ensureIndexes } from '../src/db/connect.js';
import { createAmbulanceRepository, createHospitalRepository } from '../src/db/repositories/named.js';
import { createSignalRepository } from '../src/db/repositories/signals.js';
import { createUserRepository } from '../src/db/repositories/users.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

const SEED = 42;

function readPassword(name) {
  const password = process.env[name]?.trim() ?? '';
  if (password.length < 8) throw new Error(`${name} needs at least 8 characters. Run "npm run setup:env" to create it.`);
  return password;
}

let client;
try {
  const config = readConfig();
  const passwords = {
    admin: readPassword('SEED_ADMIN_PASSWORD'),
    ...(!config.realOnly && { dispatcher: readPassword('SEED_DISPATCHER_PASSWORD'), driver: readPassword('SEED_DRIVER_PASSWORD') }),
  };
  const [graph, hospitalFile] = await Promise.all([
    loadGraph(),
    readDataFile('hospitals.json'),
  ]);
  const data = buildSeedData(graph, hospitalFile.hospitals, SEED);

  const connection = await connectDb(config);
  client = connection.client;
  await claimDatabase(connection.db, config);
  await ensureIndexes(connection.db);
  await createHospitalRepository(connection.db).upsertMany(data.hospitals);
  const ambulances = createAmbulanceRepository(connection.db);
  await ambulances.upsertMany(data.ambulances.map((ambulance) => ({ ...ambulance, ...(config.realOnly ? { duty: 'NEW', mode: null } : { duty: 'SIMULATED', mode: 'DEMO' }) })));

  const seeded = new Set(data.ambulances.map(({ code }) => code));
  const fleet = (await ambulances.listActive()).filter(({ code }) => seeded.has(code));
  const users = accountsToSeed(fleet, config.realOnly);
  await createUserRepository(connection.db).upsertMany(
    await Promise.all(users.map(async (user) => ({ ...user, ...(user.role !== 'admin' && { areaId: DEFAULT_AREA }), disabled: false, passwordHash: await hashPassword(passwords[user.role]) }))),
  );
  await createSignalRepository(connection.db).upsertMany(data.signals);
  console.log(
    `Seeded ${users.length} users, ${data.ambulances.length} ambulances, ${data.hospitals.length} hospitals and ${data.signals.length} signals.`,
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
