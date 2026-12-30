// Plans the waiting spots for every part of the day once, because the server
// must not stop to think while the simulation runs. Needed again after a new
// demand.json, predictions.json or graph.json. Run: npm run plan:spots

import { writeFile } from 'node:fs/promises';
import { BLOCK_HOURS } from '../src/core/demand.js';
import { createPlanner } from '../src/core/redeploy.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const MOST_AMBULANCES = 12; // for more, the server plans when it is needed

const demand = await readDataFile('demand.json');
const planner = createPlanner(await loadGraphWithPredictions(), demand);
const spots = Object.fromEntries(['weekday', 'weekend'].map((dayType) => [dayType, (
  Array.from({ length: 24 / BLOCK_HOURS }, (_, block) => (
    Array.from({ length: MOST_AMBULANCES }, (_, i) => planner.spots(dayType, block, i + 1))
  ))
)]));
await writeFile(new URL('../data/waitingSpots.json', import.meta.url), `${JSON.stringify({
  note: 'Made by "npm run plan:spots" in backend from expected calls that were learned from simulated calls. spots[day type][part of the day][number of ambulances - 1]',
  demandVersion: demand.modelVersion, blockHours: BLOCK_HOURS, spots,
})}\n`);
console.log('Saved data/waitingSpots.json');
