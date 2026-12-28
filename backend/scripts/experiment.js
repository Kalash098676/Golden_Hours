// Races the corridor against normal signals many times and saves the result.
// Needs no database. Run: npm run experiment           (100 races)
//                     or: npm run experiment -- 300    (another number)

import { readFile, writeFile } from 'node:fs/promises';
import { checkPredictions } from '../src/checkPredictions.js';
import { planRaces, runRace, summariseRaces } from '../src/core/experiment.js';
import { buildSeedData } from '../src/core/seedData.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';
import { drawHistogram } from './histogram.js';

const EXPERIMENT_SEED = 2026;
const count = Number(process.argv[2] ?? 100);

try {
  if (!Number.isInteger(count) || count < 2 || count > 2000) throw new Error('Choose between 2 and 2000 races');

  const predictions = JSON.parse(await readFile(new URL('../../ml/output/predictions.json', import.meta.url), 'utf8'));
  checkPredictions(await loadGraph(), predictions);
  const graph = await loadGraph(new Map(predictions.segments.map(({ edgeId, ...hours }) => [edgeId, hours])));

  // The same starting ambulances and hospitals as "npm run seed".
  const { ambulances, hospitals } = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
  const city = {
    ambulances: ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: hospitals.map((hospital) => ({ ...hospital, id: hospital.name, freeBeds: hospital.totalBeds })),
  };

  const races = planRaces(graph, { count, seed: EXPERIMENT_SEED }).map((plan) => runRace(graph, { ...city, ...plan }));
  const summary = summariseRaces(races);
  const docs = new URL('../../docs/', import.meta.url);
  const note = 'Simulated trips only. On the normal side the ambulance waits at every red light, which may overstate the saving.';
  await writeFile(new URL('experiment.json', docs), `${JSON.stringify({ note, experimentSeed: EXPERIMENT_SEED, summary, races }, null, 1)}\n`);
  await writeFile(new URL('experiment.svg', docs), drawHistogram(races, summary));
  console.log(summary);
  console.log('Saved docs/experiment.json and docs/experiment.svg');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
