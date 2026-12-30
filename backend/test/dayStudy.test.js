// Whole days: the same day for every method, and honest counting.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CALLS_PER_DAY, compareDays, CONDITIONS, DAY_SECONDS, describeDays, HEAVY, OUTAGE, planDay, poisson, runDay, SURGE,
} from '../src/core/dayStudy.js';
import { createRng } from '../src/core/rng.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h', name: 'Hospital', nodeId: 'd', specialties: ['general', 'cardiac', 'trauma', 'stroke', 'maternity'], totalBeds: 50, freeBeds: 50 };
const city = { hospitals: [hospital], signals: [], ambulances: [{ id: 'a1', code: 'AMB-1' }, { id: 'a2', code: 'AMB-2' }] };
const plan = (condition, seed = 7) => planDay(graph, { seed, condition, ambulances: 2 });
const call = (id, at, nodeId = 'c', severity = 1) => ({ id, at, nodeId, severity, type: 'other' });
const quiet = { seed: 1, condition: 'normal', missing: [], jams: [], slowdown: 1, endsAt: 1800 };
const method = { spots: ['a', 'a'], corridor: false };

test('the same seed gives the same day, and a condition changes only its own part', () => {
  const normal = plan('normal');
  assert.deepEqual(normal, plan('normal'));
  assert.notDeepEqual(normal.calls, plan('normal', 8).calls);
  const withoutId = ({ calls }) => calls.map(({ id, ...rest }) => rest);
  assert.deepEqual(plan('fewerAmbulances').calls, normal.calls);
  assert.deepEqual(plan('fewerAmbulances').jams, normal.jams);
  assert.deepEqual(plan('heavyTraffic').calls, normal.calls);
  assert.equal(plan('heavyTraffic').jams.length, HEAVY.jams);
  const surge = withoutId(plan('surge'));
  for (const usual of withoutId(normal)) assert.ok(surge.some((item) => JSON.stringify(item) === JSON.stringify(usual)));
  const extraHours = surge.length - normal.calls.length;
  assert.ok(extraHours > 0);
  const inSurge = ({ at }) => at >= SURGE.fromHour * 3600 && at < (SURGE.fromHour + SURGE.hours) * 3600;
  assert.equal(surge.filter(inSurge).length - normal.calls.filter(inSurge).length, extraHours);
  assert.equal(new Set(plan('fewerAmbulances').missing).size, OUTAGE.ambulances);
  assert.throws(() => plan('sunny'), /Unknown condition/);
  assert.equal(CONDITIONS.length, 4);
});

test('calls come only from the given places, at about the planned rate', () => {
  const days = Array.from({ length: 200 }, (_, seed) => planDay(graph, { seed, condition: 'normal', ambulances: 2, places: ['b', 'c'] }));
  const calls = days.flatMap((day) => day.calls);
  assert.ok(calls.every(({ nodeId, at }) => ['b', 'c'].includes(nodeId) && at >= 0 && at < DAY_SECONDS));
  assert.ok(Math.abs(calls.length / 200 - CALLS_PER_DAY) < 3);
  const rng = createRng(3);
  const counts = Array.from({ length: 5000 }, () => poisson(rng, 4));
  const mean = counts.reduce((sum, value) => sum + value, 0) / counts.length;
  const variance = counts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / counts.length;
  assert.ok(Math.abs(mean - 4) < 0.1 && Math.abs(variance - 4) < 0.3);
});

test('with all ambulances busy the next patient waits, and nobody is forgotten', () => {
  const day = runDay(graph, city, { ...quiet, calls: [call('c1', 0), call('c2', 0), call('c3', 10)] }, method);
  assert.deepEqual(day.calls.map(({ wait }) => wait < 1), [true, true, false]);
  assert.ok(day.calls.every(({ response, total }) => response > 0 && total > response));
  assert.ok(day.utilization > 0 && day.utilization < 1);
});

test('after a trip an ambulance drives back to its spot', () => {
  // From d, where the hospital is, a is one road away. From a, c is two roads away.
  const calls = [call('c1', 0), call('c2', 900)];
  const one = { ...city, ambulances: [city.ambulances[0]] };
  const [first, second] = runDay(graph, one, { ...quiet, calls }, { ...method, spots: ['a'] }).calls;
  assert.ok(Math.abs(first.response - second.response) < 0.5, `${first.response} and ${second.response}`);
});

test('a missing ambulance takes no calls, and is back afterwards', () => {
  const from = OUTAGE.fromHour * 3600;
  const back = from + OUTAGE.hours * 3600;
  const calls = [call('c1', from + 60), call('c2', from + 60), call('c3', back + 60), call('c4', back + 60)];
  const day = runDay(graph, city, { ...quiet, calls, missing: [0], endsAt: back + 1800 }, method);
  assert.deepEqual(day.calls.map(({ wait }) => wait < 1), [true, false, true, true]);
});

test('patients who were never reached count in every number', () => {
  const day = (responses) => ({ calls: responses.map((response) => ({ severity: 1, wait: 0, response, total: response })), utilization: 0.5, coverage: 0.5 });
  const summary = describeDays([day([100, 200]), day([300, null])]);
  assert.equal(summary.unserved, 1);
  assert.equal(summary.calls, 4);
  assert.equal(summary.withinTarget[0], 50);
  assert.equal(summary.meanResponse, (600 + 10800) / 4);
  const better = compareDays([day([300]), day([400]), day([500])], [day([200]), day([350]), day([420])]);
  assert.equal(better.meanResponse.better, 3);
  assert.ok(better.meanResponse.mean > 0);
  assert.ok(better.withinTarget.mean > 0);
});
