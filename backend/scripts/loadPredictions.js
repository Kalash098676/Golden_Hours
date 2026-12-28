// Copies the Python model's predictions into MongoDB.
// Run: npm run load:predictions    (safe to run again)

import { readFile } from 'node:fs/promises';
import { checkPredictions } from '../src/checkPredictions.js';
import { readConfig } from '../src/config.js';
import { connectDb, ensureIndexes } from '../src/db/connect.js';
import { createPredictionRepository } from '../src/db/repositories/traffic.js';
import { loadGraph } from '../src/loadGraph.js';

const FILE = new URL('../../ml/output/predictions.json', import.meta.url);
let client;
try {
  const config = readConfig();
  const predictions = JSON.parse(await readFile(FILE, 'utf8'));
  checkPredictions(await loadGraph(), predictions);
  const connection = await connectDb(config);
  client = connection.client;
  await ensureIndexes(connection.db);
  await createPredictionRepository(connection.db).save(predictions);
  console.log(`Loaded ${predictions.segments.length} road predictions from ${predictions.chosenModel}.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client?.close();
}
