// Which planner is best when calls come more often from some places than from
// others? Needs no database, but the calls of ml/train_demand.py.
//
//   npm run experiment:planner -- choose   weeks 21-24: compares the candidates and saves the choice
//   npm run experiment:planner             weeks 25-28: the final test of the choice, on new days
//
// The rule for the choice was fixed before the first run: of all planners within
// 3 seconds of the shortest average response, the one with the least driving.

import { writeFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import {
  compareDays, CONDITIONS, DAY_MEASURES, describeDays, HEAVY, OUTAGE, planDay, runDay, SURGE, TARGETS, UNSERVED_SECONDS,
} from '../src/core/dayStudy.js';
import { BLOCK_HOURS, blockOf, createDemand, driveTable, hoursOf } from '../src/core/demand.js';
import { average, round } from '../src/core/experiment.js';
import {
  anneal, BUSY_SECONDS, busyShare, createObjective, evolve, FULL_OBJECTIVE, GAP_LIMIT, greedy, swapUntilBest,
} from '../src/core/optimizer.js';
import { createPlanner } from '../src/core/redeploy.js';
import { createRng } from '../src/core/rng.js';
import { mainRoadNodes } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { correctForMany } from '../src/core/statistics.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { answerAsWorker, runOnAllCores } from './onAllCores.js';

const CLOSE_ENOUGH_SECONDS = 3;
const CHOICE_FILE = '../../docs/planner-choice.json';

const graph = await loadGraphWithPredictions();
const seedData = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
const city = { ...cityFromSeed(seedData), signals: seedData.signals };
const demandData = await readDataFile('demand.json');
const saved = await readDataFile('../../ml/output/calls.json');
const count = city.ambulances.length;
const uniform = (await readDataFile('../../docs/placement.json')).plannedSpots.map(({ nodeId }) => nodeId);
const hospitals = Array.from({ length: count }, (_, i) => city.hospitals[i % city.hospitals.length].nodeId);

const rules = {
  eager: { minGainSeconds: 5, perDrivenSecond: 0.02 },
  moderate: { minGainSeconds: 10, perDrivenSecond: 0.05 },
  strict: { minGainSeconds: 20, perDrivenSecond: 0.1 },
};
/** Every method has green lights and starts at the planned spots, except for the ambulances parked at hospitals. */
const METHODS = {
  hospitals: { spots: hospitals },
  uniform: { spots: uniform },
  demandClosest: { spots: uniform, objective: { useBusy: false } },
  demandBusy: { spots: uniform, objective: {} },
  demandFull: { spots: uniform, objective: FULL_OBJECTIVE },
  dynamicEager: { spots: uniform, objective: FULL_OBJECTIVE, dynamic: true, rule: rules.eager },
  dynamicModerate: { spots: uniform, objective: FULL_OBJECTIVE, dynamic: true, rule: rules.moderate },
  dynamicStrict: { spots: uniform, objective: FULL_OBJECTIVE, dynamic: true, rule: rules.strict },
};
const CANDIDATES = Object.keys(METHODS).filter((name) => name !== 'hospitals');
const planners = new Map();
function plannerFor(objective) {
  const key = JSON.stringify(objective);
  if (!planners.has(key)) planners.set(key, createPlanner(graph, demandData, objective));
  return planners.get(key);
}

const daysIn = ([from, to]) => saved.days.filter(({ day }) => day >= from && day < to);
const callOf = ([at, nodeId, type, severity]) => ({ at, nodeId, type: saved.types[type], severity });

/** In a surge the same hours of other days are added, so that extra calls follow the same pattern. */
function callsOf(day, condition, days) {
  const own = day.calls.map(callOf);
  if (condition !== 'surge') return own;
  const others = days.filter(({ dayType, day: number }) => dayType === day.dayType && number !== day.day);
  const start = others.findIndex(({ day: number }) => number > day.day);
  const added = Array.from({ length: SURGE.factor - 1 }, (_, i) => others[(Math.max(start, 0) + i) % others.length]);
  const inSurge = ({ at }) => at >= SURGE.fromHour * 3600 && at < (SURGE.fromHour + SURGE.hours) * 3600;
  return [...own, ...added.flatMap(({ calls }) => calls.map(callOf).filter(inSurge))];
}

const runsOf = ({ range, conditions, methods }) => conditions.flatMap((condition) => methods.flatMap((method) => (
  daysIn(range).map((day) => ({ condition, method, day }))
)));

if (isMainThread) await main(process.argv[2]);
else {
  answerAsWorker(runsOf, ({ condition, method, day }, { range }) => {
    const plan = planDay(graph, {
      seed: 5000 + day.day, condition, ambulances: count, dayType: day.dayType, calls: callsOf(day, condition, daysIn(range)),
    });
    const { objective, ...rest } = METHODS[method];
    return runDay(graph, city, plan, { ...rest, corridor: true, planner: objective && plannerFor(objective) });
  });
}

async function runAll(data) {
  const runs = runsOf(data);
  const results = await runOnAllCores(import.meta.url, data, { total: runs.length });
  return (condition, method) => results.filter((_, i) => runs[i].condition === condition && runs[i].method === method);
}

async function save(name, study) {
  await writeFile(new URL(name, import.meta.url), `${JSON.stringify(study, null, 1)}\n`);
}

async function main(mode) {
  if (mode === 'choose') await choose();
  else await finalTest();
}

async function choose() {
  const daysOf = await runAll({ range: saved.chooseDays, conditions: ['normal'], methods: CANDIDATES });
  const methods = Object.fromEntries(CANDIDATES.map((name) => [name, describeDays(daysOf('normal', name))]));
  console.table(methods);
  const fastest = Math.min(...Object.values(methods).map(({ meanResponse }) => meanResponse));
  const [chosen] = Object.entries(methods)
    .filter(([, { meanResponse }]) => meanResponse <= fastest + CLOSE_ENOUGH_SECONDS)
    .sort(([, a], [, b]) => a.movingMinutesPerAmbulance - b.movingMinutesPerAmbulance)[0];
  // The fastest one is tested too, so that the final test shows what the choice gives up.
  const [fastestName] = Object.entries(methods).sort(([, a], [, b]) => a.meanResponse - b.meanResponse)[0];
  const searches = compareSearches();
  console.table(searches.methods);
  await save(CHOICE_FILE, {
    note: 'Made by "npm run experiment:planner -- choose" in backend, on simulated calls of weeks 21-24.',
    rule: `Of all planners within ${CLOSE_ENOUGH_SECONDS} s of the shortest average response, the one with the least driving.`,
    days: daysIn(saved.chooseDays).length, chosen, fastest: fastestName, settings: { [chosen]: METHODS[chosen].rule ?? null, objective: METHODS[chosen].objective ?? null },
    methods, searches,
  });
  console.log(`Chosen: ${chosen}, fastest: ${fastestName}`);
}

/** Four ways to search for the best spots, on the same objective, for every part of the day. */
function compareSearches() {
  const demand = createDemand(graph, demandData);
  const candidates = mainRoadNodes(graph);
  const size = candidates.length;
  const searches = {
    greedy: (objective) => greedy(objective, size, count),
    greedyAndSwap: (objective) => swapUntilBest(objective, size, greedy(objective, size, count)),
    simulatedAnnealing: (objective, rng) => anneal(objective, size, count, rng),
    geneticAlgorithm: (objective, rng) => evolve(objective, size, count, rng),
  };
  const found = Object.fromEntries(Object.keys(searches).map((name) => [name, []]));
  const cases = ['weekday', 'weekend'].flatMap((dayType) => Array.from({ length: 24 / BLOCK_HOURS }, (_, block) => ({ dayType, block })));
  cases.forEach(({ dayType, block }, i) => {
    const hours = hoursOf(block);
    const drive = driveTable(graph, demand.patients({ dayType, hours }), candidates, { dayType, hour: hours[1] });
    const objective = createObjective(drive, { busy: busyShare(demand.callsPerHour({ dayType, hours }), count), ...FULL_OBJECTIVE });
    for (const [name, search] of Object.entries(searches)) {
      const started = performance.now();
      const spots = search(objective, createRng(i + 1));
      found[name].push({ ms: performance.now() - started, value: objective(spots) });
    }
  });
  const best = cases.map((_, i) => Math.min(...Object.values(found).map((list) => list[i].value)));
  return {
    cases: cases.length,
    methods: Object.fromEntries(Object.entries(found).map(([name, list]) => [name, {
      averageObjective: round(average(list.map(({ value }) => value))),
      foundBest: list.filter(({ value }, i) => value <= best[i] + 0.01).length,
      milliseconds: Math.round(average(list.map(({ ms }) => ms))),
    }])),
  };
}

async function finalTest() {
  const choice = await readDataFile(`../${CHOICE_FILE.replace('../../', '../')}`);
  const methods = [...new Set(['hospitals', 'uniform', choice.chosen, choice.fastest])];
  const questions = [['uniform', choice.chosen], ['hospitals', choice.chosen], ['uniform', choice.fastest], [choice.chosen, choice.fastest]]
    .filter(([from, to]) => from !== to);
  const daysOf = await runAll({ range: saved.testDays, conditions: CONDITIONS, methods });
  const conditions = Object.fromEntries(CONDITIONS.map((condition) => [condition, {
    methods: Object.fromEntries(methods.map((name) => [name, describeDays(daysOf(condition, name))])),
    comparisons: questions.map(([from, to]) => ({ from, to, ...compareDays(daysOf(condition, from), daysOf(condition, to)) })),
  }]));
  const tests = Object.values(conditions).flatMap(({ comparisons }) => comparisons.flatMap((item) => Object.keys(DAY_MEASURES).map((name) => item[name])));
  const corrected = correctForMany(tests.map(({ p }) => p));
  tests.forEach((test, i) => Object.assign(test, { p: Number(corrected[i].toPrecision(2)), significant: corrected[i] < 0.05 }));
  for (const [condition, { methods: described, comparisons }] of Object.entries(conditions)) {
    console.log(`\n${condition}`);
    for (const [name, x] of Object.entries(described)) {
      console.log(`  ${name.padEnd(16)} mean ${x.meanResponse} median ${x.medianResponse} p90 ${x.p90Response} critical ${x.criticalResponse} within ${x.withinTarget} unserved ${x.unserved} coverage ${x.coverage} moving ${x.movingMinutesPerAmbulance}`);
    }
    for (const { from, to, ...item } of comparisons) {
      console.log(`  ${from} -> ${to}: ${Object.keys(DAY_MEASURES).map((name) => `${name} ${item[name].mean} (${item[name].confidence95.join(' to ')}) p=${item[name].p}`).join(' | ')}`);
    }
  }
  await save('../../docs/planner.json', {
    note: 'Made by "npm run experiment:planner" in backend, on simulated calls of weeks 25-28 that no method has seen. There are no real call records.',
    days: daysIn(saved.testDays).length, tests: tests.length, chosen: choice.chosen, fastest: choice.fastest,
    demandMethod: demandData.chosenMethod, demandResults: demandData.results,
    assumptions: { ambulances: count, blockHours: BLOCK_HOURS, lastBlock: blockOf(23), busySeconds: BUSY_SECONDS, gapLimit: GAP_LIMIT, objective: FULL_OBJECTIVE, surge: SURGE, heavyTraffic: HEAVY, fewerAmbulances: OUTAGE, targets: TARGETS, unservedSeconds: UNSERVED_SECONDS },
    conditions,
  });
}
