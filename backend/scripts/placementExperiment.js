// Does it matter more where ambulances wait, or whether lights turn green?
// Needs no database. Run: npm run experiment:placement
//
// The work is split over the processor's cores. Every trip has its own seed,
// so the result does not depend on how many cores there are.

import { writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { raceResults, round } from '../src/core/experiment.js';
import { averageDrive, chooseSpots, driveTimes } from '../src/core/placement.js';
import { averageTrips, compareTrips, describeTrips, planPatients } from '../src/core/placementStudy.js';
import { createRng } from '../src/core/rng.js';
import { mainRoadNodes } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const STUDY_SEED = 2027;
const PLANNING = 400;
const TESTING = 400;
const RANDOM_LAYOUTS = 20;

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const { planning, testing } = planPatients(graph, { planning: PLANNING, testing: TESTING, seed: STUDY_SEED });

/** Both sides of a race for one patient, with ambulances waiting at the given spots. */
function runTrips(spots, patient) {
  const ambulances = city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] }));
  const results = raceResults(graph, { ...patient, ambulances, hospitals: city.hospitals });
  return Object.fromEntries(Object.entries(results).map(([side, { totalSeconds, responseSeconds }]) => [side, { totalSeconds, responseSeconds }]));
}

if (isMainThread) await main();
else {
  const { layouts, worker, workers } = workerData;
  const mine = testing.map((patient, i) => ({ patient, i })).filter(({ i }) => i % workers === worker);
  parentPort.postMessage(mine.map(({ patient, i }) => ({ i, trips: layouts.map((spots) => runTrips(spots, patient)) })));
}

/** @returns {Promise<object[][]>} for each layout, each test patient's { normal, corridor } */
async function runAll(layouts) {
  const workers = Math.max(1, availableParallelism() - 2); // leave some room for other programs
  const parts = await Promise.all(Array.from({ length: workers }, (_, worker) => new Promise((resolve, reject) => {
    const thread = new Worker(new URL(import.meta.url), { workerData: { layouts, worker, workers } });
    thread.once('message', resolve);
    thread.once('error', reject);
  })));
  const byPatient = parts.flat().sort((a, b) => a.i - b.i);
  return layouts.map((_, layout) => byPatient.map(({ trips }) => trips[layout]));
}

async function main() {
  const candidates = mainRoadNodes(graph);
  const count = city.ambulances.length;
  const rows = driveTimes(graph, planning);
  const planned = chooseSpots(rows, candidates, count).spots;
  const current = city.ambulances.map(({ nodeId }) => nodeId);
  // Six ambulances and five hospitals: the first hospital in the list gets two.
  const hospitals = Array.from({ length: count }, (_, i) => city.hospitals[i % city.hospitals.length].nodeId);
  const rng = createRng(STUDY_SEED);
  const random = Array.from({ length: RANDOM_LAYOUTS }, () => Array.from({ length: count }, () => rng.pick(candidates)));

  const [currentTrips, plannedTrips, hospitalTrips, ...randomTrips] = await runAll([current, planned, hospitals, ...random]);
  const side = (trips, name) => trips.map((trip) => trip[name]);
  const randomAverage = (name) => averageTrips(randomTrips.map((trips) => side(trips, name)));

  const cases = {
    current: side(currentTrips, 'normal'),
    corridorOnly: side(currentTrips, 'corridor'),
    placementOnly: side(plannedTrips, 'normal'),
    both: side(plannedTrips, 'corridor'),
  };
  const baselines = { random: randomAverage('normal'), hospitals: side(hospitalTrips, 'normal') };
  const from = (start) => Object.fromEntries(Object.entries(cases).filter(([name]) => name !== 'current')
    .map(([name, trips]) => [name, compareTrips(start, trips)]));

  const testRows = driveTimes(graph, testing);
  const study = {
    note: 'Made by "npm run experiment:placement" in backend. Simulated trips only. Each patient is the only call at that moment, all ambulances are free, and every place is equally likely (assumed).',
    seed: STUDY_SEED,
    planningPatients: PLANNING,
    testPatients: TESTING,
    randomLayouts: RANDOM_LAYOUTS,
    cases: Object.fromEntries(Object.entries({ ...cases, ...baselines }).map(([name, trips]) => [name, describeTrips(trips)])),
    savedComparedWithCurrent: from(cases.current),
    // The current spots are themselves one random layout, so this is the fairer test.
    savedComparedWithRandom: { corridorOnly: compareTrips(baselines.random, randomAverage('corridor')), placementOnly: compareTrips(baselines.random, cases.placementOnly), both: compareTrips(baselines.random, cases.both) },
    savedComparedWithHospitals: { corridorOnly: compareTrips(baselines.hospitals, side(hospitalTrips, 'corridor')), placementOnly: compareTrips(baselines.hospitals, cases.placementOnly), both: compareTrips(baselines.hospitals, cases.both) },
    predictedDrive: { // seconds, without red lights
      planningPatients: { current: round(averageDrive(rows, current)), planned: round(averageDrive(rows, planned)) },
      testPatients: { current: round(averageDrive(testRows, current)), planned: round(averageDrive(testRows, planned)) },
    },
    plannedSpots: planned.map((id) => ({ nodeId: id, position: [graph.nodes.get(id).lat, graph.nodes.get(id).lon] })),
  };
  const text = `${JSON.stringify(study, null, 1)}\n`;
  await writeFile(new URL('../../docs/placement.json', import.meta.url), text);
  await writeFile(new URL('../../frontend/src/data/placement.json', import.meta.url), text);
  console.log(JSON.stringify({ cases: study.cases, vsCurrent: study.savedComparedWithCurrent, vsRandom: study.savedComparedWithRandom, vsHospitals: study.savedComparedWithHospitals, drive: study.predictedDrive }, null, 1).replace(/\n {3,}/g, ' '));
}
