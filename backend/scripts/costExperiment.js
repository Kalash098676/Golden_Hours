// What does the green corridor cost other drivers, and how early should lights
// turn green? Needs no database. Run: npm run experiment:cost
//
// It uses the test patients and the planned spots of "npm run experiment:placement".

import { writeFile } from 'node:fs/promises';
import { isMainThread } from 'node:worker_threads';
import { averageOf, compareWithBaseline, ENOUGH_SHARE, recommendLead, RECOVERY_SECONDS, runRules } from '../src/core/costStudy.js';
import { ON_SCENE_SECONDS } from '../src/core/engine.js';
import { planPatients } from '../src/core/placementStudy.js';
import { buildSeedData } from '../src/core/seedData.js';
import { CHECK_SECONDS, PAST_QUEUE_MPS, VEHICLE_LENGTH_M } from '../src/core/signals/careful.js';
import { priorityFor } from '../src/core/signals/policy.js';
import { LANES, LEAVING_PER_LANE, PEAK_ARRIVALS } from '../src/core/signals/queues.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { drawTradeOff } from './tradeOffChart.js';
import { answerAsWorker, runOnAllCores } from './onAllCores.js';

const LEADS = [5, 10, 20, 30, 45];
const DRIVING = { waits: false, careful: true };
const forBoth = (make) => Object.fromEntries(Object.entries(DRIVING).map(([name, careful]) => [name, make(careful)]));
const TRAFFIC_FACTORS = [0.5, 1.1]; // less and more traffic than assumed
const FACTOR_PATIENTS = 100;

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const placement = await readDataFile('../../docs/placement.json');
const { testing } = planPatients(graph, {
  planning: placement.planningPatients, testing: placement.testPatients, seed: placement.seed,
});
const currentSpots = city.ambulances.map(({ nodeId }) => nodeId);
const plannedSpots = placement.plannedSpots.map(({ nodeId }) => nodeId);

if (isMainThread) await main();
else {
  answerAsWorker(({ patients }) => testing.slice(0, patients), (patient, { spots, rules, trafficFactor }) => {
    const ambulances = city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] }));
    return runRules(graph, { ...patient, ambulances, hospitals: city.hospitals }, rules, { trafficFactor });
  });
}

/** @returns {Promise<(leadSeconds: number|null, careful: boolean) => object[]>} the trips of one rule */
async function run({ leads, ...options }) {
  const rules = [null, ...leads].flatMap((leadSeconds) => Object.values(DRIVING).map((careful) => ({ leadSeconds, careful })));
  const tripsOf = await runAll(rules, options);
  return (leadSeconds, careful) => tripsOf(rules.findIndex((rule) => rule.leadSeconds === leadSeconds && rule.careful === careful));
}

/** @returns {Promise<(index: number) => object[]>} the trips of the rule at this position */
async function runAll(rules, { spots = currentSpots, trafficFactor = 1, patients = testing.length } = {}) {
  const byPatient = await runOnAllCores(import.meta.url, { rules, spots, trafficFactor, patients });
  return (index) => byPatient.map((trips) => trips[index]);
}

/**
 * Every severity with a full corridor and with the policy of the live map. The
 * same patients are used three times, so only the rule differs.
 */
async function comparePriorities(leadSeconds) {
  const both = Object.values(DRIVING).map((careful) => ({ careful }));
  const rules = both.flatMap(({ careful }) => [
    { careful, leadSeconds: null },
    ...[1, 2, 3].flatMap((severity) => [true, false].map((sameForAll) => ({ careful, leadSeconds, severity, sameForAll }))),
  ]);
  const tripsOf = await runAll(rules);
  return forBoth((careful) => {
    const find = (check) => tripsOf(rules.findIndex((rule) => rule.careful === careful && check(rule)));
    const normal = find((rule) => rule.leadSeconds === null);
    const result = (severity, sameForAll) => {
      const trips = find((rule) => rule.severity === severity && rule.sameForAll === sameForAll);
      return { totalSeconds: averageOf(trips, 'totalSeconds'), redsPassed: averageOf(trips, 'redsPassed'), ...compareWithBaseline(normal, trips) };
    };
    return [1, 2, 3].map((severity) => ({
      severity, priority: priorityFor(severity, { enabled: true }), fullCorridor: result(severity, true), policy: result(severity, false),
    }));
  });
}

/** Every lead time against normal signals, for one way of driving. */
function describe(tripsOf, careful) {
  const normal = tripsOf(null, careful);
  const leads = LEADS.map((leadSeconds) => {
    const trips = tripsOf(leadSeconds, careful);
    return { leadSeconds, totalSeconds: averageOf(trips, 'totalSeconds'), redsPassed: averageOf(trips, 'redsPassed'), ...compareWithBaseline(normal, trips) };
  });
  return {
    normal: { totalSeconds: averageOf(normal, 'totalSeconds'), redsPassed: averageOf(normal, 'redsPassed') },
    leads,
    recommendedLead: recommendLead(leads.map(({ leadSeconds, saved }) => ({ leadSeconds, savedSeconds: saved.mean }))),
  };
}

async function main() {
  const current = await run({ leads: LEADS });
  const driving = forBoth((careful) => describe(current, careful));

  // Do planned spots still help more than the corridor, now that there are queues?
  const best = driving.waits.recommendedLead;
  const planned = await run({ leads: [best], spots: plannedSpots });
  const withSpots = forBoth((careful) => {
    const start = current(null, careful);
    const cases = { corridorOnly: current(best, careful), placementOnly: planned(null, careful), both: planned(best, careful) };
    return Object.fromEntries(Object.entries(cases).map(([name, trips]) => (
      // Only the ambulance's time: delays of separate runs cover different lengths of time.
      [name, { totalSeconds: averageOf(trips, 'totalSeconds'), saved: compareWithBaseline(start, trips).saved }]
    )));
  });

  const bySeverity = { leadSeconds: best, ...await comparePriorities(best) };

  const otherTraffic = [];
  for (const trafficFactor of TRAFFIC_FACTORS) {
    const trips = await run({ leads: LEADS, trafficFactor, patients: FACTOR_PATIENTS });
    otherTraffic.push({ trafficFactor, patients: FACTOR_PATIENTS, ...forBoth((careful) => describe(trips, careful)) });
  }

  const study = {
    note: 'Made by "npm run experiment:cost" in backend. Simulated trips and simulated queues only. extraDelay is the extra waiting of all other vehicles together, in vehicle-seconds per ambulance trip.',
    seed: placement.seed,
    patients: testing.length,
    assumptions: {
      peakArrivalsPerHour: PEAK_ARRIVALS, lanes: LANES, leavingPerLanePerSecond: LEAVING_PER_LANE,
      recoverySeconds: RECOVERY_SECONDS, enoughShare: ENOUGH_SHARE, onSceneSeconds: ON_SCENE_SECONDS,
      careful: { checkSeconds: CHECK_SECONDS, pastQueueKmh: PAST_QUEUE_MPS * 3.6, vehicleLengthMeters: VEHICLE_LENGTH_M },
    },
    driving,
    withSpots: { leadSeconds: best, ...withSpots },
    bySeverity,
    otherTraffic,
  };
  const text = `${JSON.stringify(study, null, 1)}\n`;
  await writeFile(new URL('../../docs/cost.json', import.meta.url), text);
  await writeFile(new URL('../../frontend/src/data/cost.json', import.meta.url), text);
  await writeFile(new URL('../../docs/cost.svg', import.meta.url), drawTradeOff(study));
  const line = ({ leadSeconds, saved, extraDelay, redsPassed }) => `  ${leadSeconds} s: saved ${saved.mean} (${saved.confidence95}), others +${extraDelay.mean} (${extraDelay.confidence95}), reds passed ${redsPassed}`;
  for (const [title, part] of [['Assumed traffic', driving], ...otherTraffic.map((part) => [`Traffic x ${part.trafficFactor}`, part])]) {
    for (const name of Object.keys(DRIVING)) {
      const { normal, leads, recommendedLead } = part[name];
      console.log(`${title}, ambulance ${name}: normal ${normal.totalSeconds} s, ${normal.redsPassed} reds passed, recommended ${recommendedLead} s\n${leads.map(line).join('\n')}`);
    }
  }
  for (const name of Object.keys(DRIVING)) {
    for (const { severity, priority, fullCorridor, policy } of bySeverity[name]) {
      const show = ({ saved, extraDelay }) => `saved ${saved.mean} (${saved.confidence95}), others +${extraDelay.mean} (${extraDelay.confidence95})`;
      console.log(`Severity ${severity}, ambulance ${name}\n  full corridor: ${show(fullCorridor)}\n  ${priority}: ${show(policy)}`);
    }
  }
  console.log(JSON.stringify(study.withSpots, null, 1).replace(/\n {3,}/g, ' '));
}
