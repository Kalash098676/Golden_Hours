// Records one patient's trip in the four cases of the placement experiment, so
// the home page can play them. Run after "npm run experiment:placement":
//   npm run record:scenarios

import { readFile, writeFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import { raceResults } from '../src/core/experiment.js';
import { planPatients } from '../src/core/placementStudy.js';
import { recordRace, roundPosition } from '../src/core/replay.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { answerAsWorker, runOnAllCores } from './onAllCores.js';

const study = JSON.parse(await readFile(new URL('../../docs/placement.json', import.meta.url)));
const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const { testing } = planPatients(graph, { planning: study.planningPatients, testing: study.testPatients, seed: study.seed });

const layouts = [city.ambulances.map(({ nodeId }) => nodeId), study.plannedSpots.map(({ nodeId }) => nodeId)];
const inputFor = (spots, patient) => ({
  ...patient, hospitals: city.hospitals, ambulances: city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] })),
});
const bothSides = ({ normal, corridor }) => [normal, corridor];

if (isMainThread) await main();
else answerAsWorker(() => testing, (patient) => layouts.flatMap((spots) => bothSides(raceResults(graph, inputFor(spots, patient))).map(({ totalSeconds }) => totalSeconds)));

async function main() {
  const trips = await runOnAllCores(import.meta.url, {});
  const { current, corridorOnly, placementOnly, both } = study.cases;
  const averages = [current, corridorOnly, placementOnly, both].map(({ total }) => total.mean);
  // The patient whose four times are closest to the four averages: a typical trip, not the best one.
  const gap = (times) => times.reduce((sum, time, i) => sum + (time - averages[i]) ** 2, 0);
  const chosen = trips.reduce((best, times, i) => (gap(times) < gap(trips[best]) ? i : best), 0);
  const patient = testing[chosen];

  const position = (nodeId) => roundPosition([graph.nodes.get(nodeId).lat, graph.nodes.get(nodeId).lon]);
  const recordings = layouts.map((spots) => recordRace(graph, inputFor(spots, patient)));
  const data = {
    source: 'Made by "npm run record:scenarios" in backend. Trips are simulated. Roads: OpenStreetMap contributors (ODbL).',
    patient: { position: position(patient.nodeId), type: patient.type, ...patient.clock },
    spots: { current: layouts[0].map(position), planned: layouts[1].map(position) },
    hospitals: city.hospitals.map(({ name, nodeId }) => ({ name, position: position(nodeId) })),
    cases: {
      current: recordings[0].normal, corridorOnly: recordings[0].corridor,
      placementOnly: recordings[1].normal, both: recordings[1].corridor,
    },
  };
  await writeFile(new URL('../../frontend/src/data/scenarios.json', import.meta.url), `${JSON.stringify(data)}\n`);
  console.log(`Patient ${patient.seed}, times ${trips[chosen].map((time) => time.toFixed(1))}, averages ${averages}`);
}
