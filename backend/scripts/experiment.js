// Races the corridor against normal signals many times and saves the result.
// Needs no database. Run: npm run experiment           (100 races)
//                     or: npm run experiment -- 300    (another number)

import { readFile, writeFile } from 'node:fs/promises';
import { checkPredictions } from '../src/checkPredictions.js';
import { planRaces, runRace, summariseRaces } from '../src/core/experiment.js';
import { recordRace, roundPosition } from '../src/core/replay.js';
import { buildSeedData } from '../src/core/seedData.js';
import { roadShapes } from '../src/http/roadShapes.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';
import { binSavings, drawHistogram } from './histogram.js';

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

  const plans = planRaces(graph, { count, seed: EXPERIMENT_SEED });
  const races = plans.map((plan) => runRace(graph, { ...city, ...plan }));
  const summary = summariseRaces(races);
  const docs = new URL('../../docs/', import.meta.url);
  const note = 'Simulated trips only. On the normal side the ambulance waits at every red light, which may overstate the saving.';
  await writeFile(new URL('experiment.json', docs), `${JSON.stringify({ note, experimentSeed: EXPERIMENT_SEED, summary, races }, null, 1)}\n`);
  await writeFile(new URL('experiment.svg', docs), drawHistogram(races, summary));

  // The home page replays the race whose saving is closest to the average, so
  // that it shows a typical trip and not the best one.
  const gap = ({ savedSeconds }) => Math.abs(savedSeconds - summary.meanSavedSeconds);
  const typical = races.reduce((best, race) => (gap(race) < gap(best) ? race : best));
  const plan = plans.find(({ seed }) => seed === typical.seed);
  const patient = graph.nodes.get(plan.nodeId);
  const siteData = new URL('../../frontend/src/data/', import.meta.url);
  const source = 'Made by "npm run experiment" in backend. Trips are simulated.';
  await writeFile(new URL('experiment.json', siteData), `${JSON.stringify({ source, summary, bins: binSavings(races) }, null, 1)}\n`);
  await writeFile(new URL('replay.json', siteData), JSON.stringify({
    source: `${source} Roads: OpenStreetMap contributors (ODbL).`,
    race: { ...typical, patient: roundPosition([patient.lat, patient.lon]), ...recordRace(graph, { ...city, ...plan }) },
    roads: roadShapes(graph).map(({ geometry, edges: [{ roadType }] }) => ({
      main: /^(motorway|trunk|primary|secondary|tertiary)/.test(roadType),
      line: geometry.map(roundPosition),
    })),
  }));
  console.log(summary);
  console.log(`Saved docs/experiment.json, docs/experiment.svg and the home page data (seed ${typical.seed})`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
