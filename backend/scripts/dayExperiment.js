// Whole simulated days: six ways to run the ambulances, in four conditions.
// Needs no database. Run: npm run experiment:days        (30 days each)
//                     or: npm run experiment:days -- 3   (a quick look, saves nothing)
//
// Days, methods, measures and tests were fixed before the first full run.

import { writeFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import {
  CALLS_PER_DAY, compareDays, CONDITIONS, DAY_MEASURES, describeDays, HEAVY, HOUR_WEIGHTS, JAMS_PER_DAY, OUTAGE, planDay, runDay,
  SEVERITY_SHARES, SURGE, TARGETS, UNSERVED_SECONDS,
} from '../src/core/dayStudy.js';
import { BED_STAY_SECONDS } from '../src/core/beds.js';
import { ON_SCENE_SECONDS } from '../src/core/engine.js';
import { round } from '../src/core/experiment.js';
import { planPatients } from '../src/core/placementStudy.js';
import { createRng } from '../src/core/rng.js';
import { mainRoadNodes } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { correctForMany } from '../src/core/statistics.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { answerAsWorker, runOnAllCores } from './onAllCores.js';

const DAYS = 30;
const STUDY_SEED = 2028;
/** Each pair is one question. The first method is the starting point. */
const QUESTIONS = [
  ['current', 'corridorOnly'], ['current', 'planned'], ['current', 'both'],
  ['random', 'planned'], ['hospitals', 'planned'], ['hospitals', 'both'],
];

const graph = await loadGraphWithPredictions();
const seedData = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
const city = { ...cityFromSeed(seedData), signals: seedData.signals };
const placement = await readDataFile('../../docs/placement.json');
// The planned spots were chosen with some places. Calls come only from the others.
const { planning } = planPatients(graph, { planning: placement.planningPatients, testing: 0, seed: placement.seed });
const known = new Set(planning.map(({ nodeId }) => nodeId));
const places = [...graph.nodes.keys()].filter((id) => !known.has(id));

const count = city.ambulances.length;
const current = city.ambulances.map(({ nodeId }) => nodeId);
const planned = placement.plannedSpots.map(({ nodeId }) => nodeId);
const hospitals = Array.from({ length: count }, (_, i) => city.hospitals[i % city.hospitals.length].nodeId);
/** New random spots for every day, so that one lucky layout cannot decide. */
function randomSpots(day) {
  const rng = createRng(STUDY_SEED * 1000 + day);
  return Array.from({ length: count }, () => rng.pick(mainRoadNodes(graph)));
}
const METHODS = {
  current: () => ({ spots: current, corridor: false }),
  random: (day) => ({ spots: randomSpots(day), corridor: false }),
  hospitals: () => ({ spots: hospitals, corridor: false }),
  corridorOnly: () => ({ spots: current, corridor: true }),
  planned: () => ({ spots: planned, corridor: false }),
  both: () => ({ spots: planned, corridor: true }),
};

const runsOf = ({ days }) => CONDITIONS.flatMap((condition) => Object.keys(METHODS).flatMap((method) => (
  Array.from({ length: days }, (_, i) => ({ condition, method, day: i + 1 }))
)));

if (isMainThread) await main();
else {
  answerAsWorker(runsOf, ({ condition, method, day }) => {
    const plan = planDay(graph, { seed: STUDY_SEED * 1000 + day, condition, ambulances: count, places });
    return runDay(graph, city, plan, METHODS[method](day));
  });
}

async function main() {
  const days = Number(process.argv[2] ?? DAYS);
  if (!Number.isInteger(days) || days < 2 || days > 200) throw new Error('Choose between 2 and 200 days');
  const started = Date.now();
  const results = await runOnAllCores(import.meta.url, { days }, { total: runsOf({ days }).length });
  const runs = runsOf({ days });
  const daysOf = (condition, method) => results.filter((_, i) => runs[i].condition === condition && runs[i].method === method);

  const conditions = Object.fromEntries(CONDITIONS.map((condition) => [condition, {
    methods: Object.fromEntries(Object.keys(METHODS).map((method) => [method, describeDays(daysOf(condition, method))])),
    comparisons: QUESTIONS.map(([from, to]) => ({ from, to, ...compareDays(daysOf(condition, from), daysOf(condition, to)) })),
  }]));
  const tests = Object.values(conditions).flatMap(({ comparisons }) => comparisons.flatMap((item) => Object.keys(DAY_MEASURES).map((name) => item[name])));
  const corrected = correctForMany(tests.map(({ p }) => p));
  tests.forEach((test, i) => {
    test.p = Number(corrected[i].toPrecision(2));
    test.significant = corrected[i] < 0.05;
  });

  const study = {
    note: 'Made by "npm run experiment:days" in backend. Simulated days only, with assumed calls. There are no real call records.',
    seed: STUDY_SEED, days, tests: tests.length,
    assumptions: {
      ambulances: count, hospitals: city.hospitals.length, dayType: 'weekday', callsPerDay: CALLS_PER_DAY, hourWeights: HOUR_WEIGHTS,
      severityShares: SEVERITY_SHARES, jamsPerDay: JAMS_PER_DAY, surge: SURGE, heavyTraffic: HEAVY, fewerAmbulances: OUTAGE,
      targets: TARGETS, unservedSeconds: UNSERVED_SECONDS, onSceneSeconds: ON_SCENE_SECONDS, bedStaySeconds: BED_STAY_SECONDS,
    },
    conditions,
  };
  for (const [condition, { methods, comparisons }] of Object.entries(conditions)) {
    console.log(`\n${condition}`);
    console.table(methods);
    for (const { from, to, meanResponse, p90Response, withinTarget } of comparisons) {
      const show = ({ mean, confidence95, p }) => `${mean} (${confidence95.join(' to ')}) p=${p}`;
      console.log(`  ${from} -> ${to}: mean ${show(meanResponse)} | p90 ${show(p90Response)} | within ${show(withinTarget)}`);
    }
  }
  console.log(`\n${runs.length} days in ${round((Date.now() - started) / 60000)} minutes`);
  if (days !== DAYS) return;
  const text = `${JSON.stringify(study, null, 1)}\n`;
  await writeFile(new URL('../../docs/days.json', import.meta.url), text);
  await writeFile(new URL('../../frontend/src/data/days.json', import.meta.url), text);
}
