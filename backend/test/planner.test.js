// The planner that knows where calls are expected, and the moves it decides.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { blockOf, createDemand, hoursOf } from '../src/core/demand.js';
import { createWorld } from '../src/core/engine.js';
import { anneal, busyShare, chooseBest, createObjective, evolve } from '../src/core/optimizer.js';
import { assign, createPlanner, planMoves } from '../src/core/redeploy.js';
import { createRng } from '../src/core/rng.js';
import { mainRoadNodes } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';

const graph = await loadGraphWithPredictions();
const data = JSON.parse(await readFile(new URL('../data/demand.json', import.meta.url)));
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const demand = createDemand(graph, data);

// Three spots, three patients. Rows: how long each spot needs to each patient.
const drive = (rows, weights = [1, 1, 1], places = [1, 1, 1]) => ({ table: rows.map((row) => Float64Array.from(row)), weights, places });
const small = drive([[10, 100, 300], [100, 10, 300], [300, 300, 10]]);

test('the objective is the average drive when nobody is ever busy', () => {
  assert.equal(createObjective(small, {})([0, 1]), (10 + 10 + 300) / 3);
  assert.equal(createObjective(small, {})([1, 0]), createObjective(small, {})([0, 1]));
  const weighted = createObjective(drive([[10, 100, 300], [100, 10, 300], [300, 300, 10]], [0, 0, 5]), {});
  assert.equal(weighted([2]), 10);
});

test('a busy ambulance is replaced by the next one', () => {
  // Half of the time the closest is busy, and then the second one drives.
  assert.equal(createObjective(small, { busy: 0.5 })([0, 1]), (0.5 * 10 + 0.5 * 100 + 0.5 * 10 + 0.5 * 100 + 300) / 3);
  assert.equal(busyShare(0, 6), 0);
  assert.ok(busyShare(6, 6) > busyShare(6, 12));
  assert.equal(busyShare(1000, 1), 0.8);
});

test('gaps and badly served areas cost extra', () => {
  const plain = createObjective(small, {})([0, 1]);
  assert.ok(Math.abs(createObjective(small, { gapSeconds: 60 })([0, 1]) - plain - 20) < 1e-9, 'one of three is over 4 minutes away');
  assert.ok(Math.abs(createObjective(small, { fairShare: 0.1 })([0, 1]) - plain - 30) < 1e-9, 'a tenth of the worst place');
});

test('no search method finds a better plan than the one in use', () => {
  const rng = createRng(4);
  const rows = Array.from({ length: 40 }, () => Array.from({ length: 60 }, () => rng.int(10, 600)));
  const objective = createObjective(drive(rows, Array(60).fill(1), Array(60).fill(1)), { busy: 0.2 });
  const chosen = objective(chooseBest(objective, 40, 4));
  for (const spots of [anneal(objective, 40, 4, createRng(1), 3000), evolve(objective, 40, 4, createRng(1), { population: 40, generations: 40 })]) {
    assert.equal(new Set(spots).size, 4);
    assert.ok(objective(spots) >= chosen * 0.97);
  }
});

test('ambulances share the spots with the least driving', () => {
  assert.deepEqual(assign([[1, 9], [2, 100]]), { total: 11, spots: [1, 0] });
  assert.deepEqual(assign([[5]]), { total: 5, spots: [0] });
});

test('the prediction knows every place, and the expected calls are split over it', () => {
  for (const dayType of ['weekday', 'weekend']) {
    const perDay = Array.from({ length: 6 }, (_, block) => 4 * demand.callsPerHour({ dayType, hours: hoursOf(block) })).reduce((a, b) => a + b);
    assert.ok(Math.abs(perDay - 120) < 5, `${dayType}: ${perDay} calls`);
    const patients = demand.patients({ dayType, hours: [9] });
    const total = patients.reduce((sum, { weight }) => sum + weight, 0);
    assert.ok(Math.abs(total - demand.callsPerHour({ dayType, hours: [9] })) < 1e-9);
    assert.ok(Math.abs(patients.reduce((sum, { places }) => sum + places, 0) - graph.nodes.size) < 1e-6);
  }
  assert.deepEqual([0, 3, 4, 23].map(blockOf), [0, 0, 1, 5]);
  assert.throws(() => createDemand(graph, { zones: data.zones.slice(1) }), /train_demand/);
});

test('the best prediction was chosen on other weeks than the final score', () => {
  const best = data.results.reduce((a, b) => (b.choose < a.choose ? b : a));
  assert.equal(best.method, data.chosenMethod);
  assert.ok(best.test < data.results.find(({ method }) => method === 'equal_everywhere').test);
});

test('moves are planned only when they are worth it, and never for busy ambulances', () => {
  const planner = createPlanner(graph, data);
  const world = createWorld(graph, city);
  const moves = planMoves(graph, world, planner, { minGainSeconds: 1, perDrivenSecond: 0 });
  assert.ok(moves.length > 0);
  const spots = planner.spots('weekday', 2, 6);
  assert.ok(spots.every((id) => mainRoadNodes(graph).includes(id)));
  assert.ok(moves.every(({ nodeId }) => spots.includes(nodeId)));
  assert.deepEqual(planMoves(graph, world, planner, { minGainSeconds: 10_000, perDrivenSecond: 0 }), []);

  const there = createWorld(graph, { ...city, ambulances: city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] })) });
  assert.deepEqual(planMoves(graph, there, planner, { minGainSeconds: 0.1, perDrivenSecond: 0 }), []);

  const busy = { ...world, ambulances: world.ambulances.map((ambulance, i) => (i < 4 ? { ...ambulance, status: 'ON_SCENE' } : ambulance)) };
  const free = busy.ambulances.slice(4).map(({ id }) => id);
  assert.ok(planMoves(graph, busy, planner, { minGainSeconds: 0, perDrivenSecond: 0 }).every(({ ambulanceId }) => free.includes(ambulanceId)));
});

test('simulated ambulances move to their spots and come back, those with a driver never do', () => {
  const planner = createPlanner(graph, data);
  const events = [];
  const world = createWorld(graph, city);
  world.ambulances[0] = { ...world.ambulances[0], duty: 'ON' };
  const start = world.ambulances[0].nodeId;
  const runner = createSimRunner({ graph, world, speed: 10, planner, onState() {}, onEvents: (list) => events.push(...list), onError: assert.fail });
  assert.equal(runner.getSettings().autoMove, false);
  runner.step(500);
  assert.equal(events.length, 0, 'nothing moves unless someone turns it on');
  assert.equal(runner.updateSettings({ autoMove: true }).autoMove, true);
  const parked = () => runner.getWorld().ambulances.every(({ route }) => !route);
  runner.step(500);
  assert.ok(!parked());
  for (let i = 0; i < 400 && !parked(); i++) runner.step(500);
  const { ambulances } = runner.getWorld();
  assert.deepEqual(ambulances.slice(1).map(({ nodeId }) => nodeId).sort(), [...planner.spots('weekday', 2, 5)].sort());
  assert.equal(ambulances[0].nodeId, start);
  assert.equal(runner.updateSettings({ autoMove: false }).autoMove, false);
});

test('a large fleet gets a good plan quickly', () => {
  const rng = createRng(9);
  const seconds = Array.from({ length: 30 }, () => Array.from({ length: 30 }, () => rng.int(1, 900)));
  const { total, spots } = assign(seconds);
  assert.equal(new Set(spots).size, 30);
  assert.ok(total < 30 * 200);
});

test('the saved spots are the ones that the planner would choose now', async () => {
  const saved = await readDataFile('waitingSpots.json');
  assert.equal(saved.demandVersion, data.modelVersion);
  const [planner, quick] = [createPlanner(graph, data), createPlanner(graph, data, { saved })];
  for (const [dayType, block, count] of [['weekday', 2, 6], ['weekend', 5, 4]]) {
    assert.deepEqual(quick.spots(dayType, block, count), planner.spots(dayType, block, count));
    assert.equal(new Set(quick.spots(dayType, block, count)).size, count);
  }
  assert.equal(quick.spots('weekday', 2, 13).length, 13, 'a larger fleet is planned when needed');
});
