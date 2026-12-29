import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { axisTicks } from '../../frontend/src/components/charts/axis.js';
import { compareWithBaseline, delayUntil, recommendLead, runRules } from '../src/core/costStudy.js';
import { createEmergency, createWorld, DEFAULT_CORRIDOR, tick } from '../src/core/engine.js';
import { createGraph } from '../src/core/routing/graph.js';
import { carefulSeconds, CHECK_SECONDS } from '../src/core/signals/careful.js';
import { DEFAULT_TIMINGS, stepSignal } from '../src/core/signals/controller.js';
import { arrivalRate, createQueues, LANES, LEAVING_PER_LANE, PEAK_ARRIVALS, queueAt, stepQueues } from '../src/core/signals/queues.js';
import { loadGraph, readDataFile } from '../src/loadGraph.js';

// A crossing: x is the signal, with 333 m of road (33 s) on each side.
const at = { n: [0.003, 0], s: [-0.003, 0], e: [0, 0.003], w: [0, -0.003], x: [0, 0] };
const road = (from, to, roadType) => ({
  id: `${from}${to}`, from, to, length: 333, speedKmh: 36, roadType, name: roadType, geometry: [at[from], at[to]],
});
const crossing = createGraph({
  nodes: Object.entries(at).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: id === 'x' })),
  edges: ['n', 's'].flatMap((p) => [road(p, 'x', 'primary'), road('x', p, 'primary')])
    .concat(['e', 'w'].flatMap((p) => [road(p, 'x', 'tertiary'), road('x', p, 'tertiary')])),
});
const [{ id: junctionId }] = crossing.junctions.list;
const RUSH_HOUR = { dayType: 'weekday', startSeconds: 18 * 3600 };
const setup = {
  ambulances: [{ id: 'a', code: 'A', nodeId: 'w' }],
  hospitals: [{ id: 'h', name: 'H', nodeId: 'w', specialties: ['general'], totalBeds: 9, freeBeds: 9 }],
};

/** From west to east: needs the side road's green. offset moves the signal's cycle. */
function drive({ offset = 0, lead = null, careful = false, withQueues = true, factor = 1 }) {
  let world = {
    ...createWorld(crossing, {
      ...setup, signals: [{ junctionId, timings: DEFAULT_TIMINGS, offset }],
      corridor: { enabled: lead !== null, thresholdSeconds: lead ?? 0 },
    }),
    fixedTraffic: true, clock: RUSH_HOUR, carefulAtRed: careful,
  };
  if (withQueues) world.queues = createQueues(crossing, world, factor);
  world = createEmergency(crossing, world, { id: 'p', type: 'other', severity: 1, nodeId: 'e' }).world;
  while (world.emergencies[0].status !== 'ON_SCENE') ({ world } = tick(crossing, world));
  return { seconds: world.emergencies[0].times.atPatient, redsPassed: world.emergencies[0].redsPassed ?? 0, world };
}

test('traffic follows the road type and the hour', () => {
  const [primary, tertiary] = [crossing.edges.get('nx'), crossing.edges.get('wx')];
  const rush = { dayType: 'weekday', hour: 18 };
  assert.ok(arrivalRate(primary, rush) > arrivalRate(tertiary, rush));
  assert.ok(arrivalRate(primary, rush) > 5 * arrivalRate(primary, { dayType: 'weekday', hour: 3 }));
  for (let hour = 0; hour < 24; hour++) {
    assert.ok(arrivalRate(primary, { dayType: 'weekday', hour }) <= PEAK_ARRIVALS.primary / 3600);
  }
});

test('a queue grows on red, leaves at the fixed rate on green, and never goes below zero', () => {
  let world = { ...createWorld(crossing, setup), clock: RUSH_HOUR, fixedTraffic: true };
  let queues = createQueues(crossing, world, 1);
  for (let i = 0; i < 1200; i++) {
    const signals = world.signals.map((signal) => stepSignal(signal));
    const next = stepQueues(crossing, world, signals, queues);
    for (const id of ['nx', 'wx']) {
      const [before, after] = [queueAt(crossing, queues, id), queueAt(crossing, next, id)];
      const green = signals[0].state === 'GREEN' && signals[0].phase === (id === 'nx' ? 0 : 1);
      const lanes = id === 'nx' ? LANES.primary : LANES.tertiary;
      const gone = after.left - before.left;
      assert.ok(after.arrived > before.arrived && after.left <= after.arrived);
      assert.ok(green ? gone <= lanes * LEAVING_PER_LANE * 0.1 + 1e-9 : gone === 0);
    }
    assert.ok(next.delaySeconds >= queues.delaySeconds);
    world = { ...world, signals };
    queues = next;
  }
});

test('the assumed traffic fits through every signal, also with the extra traffic of the experiment', async () => {
  const city = await loadGraph();
  const cycle = 60;
  for (const [edgeId, { phase }] of city.junctions.entries) {
    const edge = city.edges.get(edgeId);
    const lanes = LANES[edge.roadType.replace('_link', '')] ?? LANES.other;
    const capacity = (lanes * LEAVING_PER_LANE * DEFAULT_TIMINGS.green[phase]) / cycle;
    for (let hour = 0; hour < 24; hour++) assert.ok(1.1 * arrivalRate(edge, { dayType: 'weekday', hour }) < capacity);
  }
});

test('the ambulance waits until everyone in front of it has left', () => {
  // The side road turns green 35 s after the start; the ambulance is there after 33 s.
  const alone = drive({ withQueues: false });
  const behind = drive({});
  assert.ok(Math.abs(alone.seconds - 68.4) < 0.5, `alone ${alone.seconds}`);
  assert.ok(behind.seconds > alone.seconds + 3, `behind others ${behind.seconds}`);
  assert.ok(drive({ factor: 0.5 }).seconds < behind.seconds);
});

test('turning green early lets the queue leave before the ambulance arrives', () => {
  const offset = 40; // the side road has just lost its green when the ambulance is near
  const [late, early] = [drive({ offset, lead: 5 }), drive({ offset, lead: 20 })];
  assert.ok(early.seconds < late.seconds, `${early.seconds} < ${late.seconds}`);
  assert.ok(late.seconds < drive({ offset }).seconds);
});

test('a careful ambulance passes at red, but needs time to look and to pass the queue', () => {
  const waits = drive({ offset: 40 });
  const careful = drive({ offset: 40, careful: true });
  assert.equal(careful.redsPassed, 1);
  assert.ok(careful.seconds < waits.seconds);
  assert.ok(careful.seconds > 66.6 + CHECK_SECONDS);
  assert.equal(drive({ offset: 40, careful: true, lead: 20 }).redsPassed, 0);
  const edge = crossing.edges.get('wx');
  const time = (waiting, isGreen) => carefulSeconds(edge, { waiting, isGreen, normalMps: 10 });
  assert.equal(time(0, false), CHECK_SECONDS);
  assert.ok(Math.abs(time(10, true) - (70 / (15 / 3.6) - 7)) < 1e-9);
  assert.equal(carefulSeconds(edge, { waiting: 10, isGreen: true, normalMps: 2 }), 0); // slower than going around
});

test('without queues and careful driving, nothing is added to the world', () => {
  const { world, redsPassed } = drive({ withQueues: false });
  assert.equal(world.queues, null);
  assert.equal(redsPassed, 0);
  assert.ok(!('stop' in world.ambulances[0]) && !('redsPassed' in world.emergencies[0]));
});

test('all rules are measured over the same time, and rules that change nothing cost nothing', () => {
  const input = { ...setup, seed: 3, type: 'other', severity: 1, nodeId: 'e', clock: RUSH_HOUR };
  const rules = [null, 5, 30].flatMap((leadSeconds) => [false, true].map((careful) => ({ leadSeconds, careful })));
  const trips = runRules(crossing, input, rules);
  assert.deepEqual(runRules(crossing, input, rules), trips);
  // A longer recovery adds the same ordinary waiting to every rule.
  const longer = runRules(crossing, input, rules, { recoverySeconds: 1230 });
  const added = longer.map(({ delaySeconds }, i) => delaySeconds - trips[i].delaySeconds);
  assert.ok(added.every((value) => value > 0 && Math.abs(value - added[0]) < 1e-3), added.join());
  // The careful trip is reused when nobody stopped. Alone, it gives the same answer.
  rules.forEach((rule, i) => {
    const [alone] = runRules(crossing, input, [rule]);
    assert.deepEqual([alone.totalSeconds, alone.redsPassed], [trips[i].totalSeconds, trips[i].redsPassed]);
  });
});

test('the total waiting does not depend on where the cycle is cut', () => {
  const { world } = drive({});
  const calm = { ...world, ambulances: [] };
  const perCycle = delayUntil(crossing, calm, world.tick + 6600) - delayUntil(crossing, calm, world.tick + 6000);
  const shifted = delayUntil(crossing, calm, world.tick + 6850) - delayUntil(crossing, calm, world.tick + 6250);
  assert.ok(Math.abs(perCycle - shifted) < 1e-6);
});

test('the comparison keeps its signs, and the shortest good lead time wins', () => {
  const trips = (...values) => values.map(([totalSeconds, delaySeconds]) => ({ totalSeconds, delaySeconds }));
  const { saved, extraDelay } = compareWithBaseline(trips([100, 50], [100, 50]), trips([90, 80], [80, 40]));
  assert.deepEqual([saved.mean, extraDelay.mean], [15, 10]);
  const options = [[45, 20], [5, 10], [10, 18], [20, 19]].map(([leadSeconds, savedSeconds]) => ({ leadSeconds, savedSeconds }));
  assert.equal(recommendLead(options), 10);
  assert.equal(recommendLead([{ leadSeconds: 5, savedSeconds: -1 }]), null);
});

test('chart axes include zero and every point', () => {
  assert.deepEqual(axisTicks(0, 23), [0, 5, 10, 15, 20, 25]);
  assert.deepEqual(axisTicks(-17, 215), [-50, 0, 50, 100, 150, 200, 250]);
});

test('the website shows the saved cost experiment', async () => {
  const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8').then(JSON.parse);
  const study = await read('docs/cost.json');
  assert.deepEqual(await read('frontend/src/data/cost.json'), study);
  for (const { leads, recommendedLead } of Object.values(study.driving)) {
    assert.equal(recommendLead(leads.map(({ leadSeconds, saved }) => ({ leadSeconds, savedSeconds: saved.mean }))), recommendedLead);
  }
});

test('the live map uses the lead time that the experiment recommends', async () => {
  const { driving } = await readDataFile('../../docs/cost.json');
  assert.equal(DEFAULT_CORRIDOR.thresholdSeconds, driving.waits.recommendedLead);
});
