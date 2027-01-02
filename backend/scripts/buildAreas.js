// Builds the maps of new hospitals on this computer and saves them in the database of MONGODB_URI. Needed if the server
// cannot download from OpenStreetMap: its public servers refuse many addresses of cloud providers, such as Render's.
// The server may run meanwhile, and uses the maps as soon as they are saved.
//   npm run build:areas

import { buildInWorker } from '../src/areas/buildInWorker.js';
import { serversWith } from '../src/areas/osm.js';
import { createAreaSystem } from '../src/areas/system.js';
import { readConfig } from '../src/config.js';
import { connectDb } from '../src/db/connect.js';
import { claimDatabase } from '../src/db/databaseKind.js';
import { createAreaGraphRepository } from '../src/db/repositories/areaGraphs.js';
import { createAreaRepository } from '../src/db/repositories/areas.js';
import { createAmbulanceRepository, createHospitalRepository } from '../src/db/repositories/named.js';
import { createSignalRepository } from '../src/db/repositories/signals.js';

let client;
try {
  const config = readConfig();
  if (config.realOnly) throw new Error('With real ambulances there are no areas of their own.');
  const connection = await connectDb(config);
  client = connection.client;
  const { db } = connection;
  await claimDatabase(db, config); // not with an older or newer database
  const areas = createAreaRepository(db);
  const { queue } = createAreaSystem({
    config, build: (input) => buildInWorker(input, { servers: serversWith(config.overpassUrl) }), builtIn: null, getHub: () => null, onBuild: ({ name, status }) => { if (status === 'BUILDING') console.log(`Building the map of ${name}…`); },
    repos: {
      areas, graphs: createAreaGraphRepository(db),
      of: (id) => ({ hospitals: createHospitalRepository(db, id), ambulances: createAmbulanceRepository(db, id), signals: createSignalRepository(db, id) }),
    },
  });
  const built = await queue.buildWaiting();
  for (const { name, status, error, roadCount, signalCount } of built) console.log(status === 'READY' ? `${name}: ready, ${roadCount} roads, signals at ${signalCount} junctions.` : `${name}: not built. ${error}`);
  const busy = (await areas.listAll()).filter(({ status }) => status === 'BUILDING');
  if (busy.length > 0) console.log(`The server is trying right now: ${busy.map(({ name }) => name).join(', ')}. Run this again in a few minutes.`);
  else if (built.length === 0) console.log('No map is waiting.');
  if (built.some(({ status }) => status !== 'READY')) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
