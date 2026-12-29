import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createEmergency, createWorld, repositionAmbulance, tick } from '../src/core/engine.js';
import { RuleError } from '../src/core/errors.js';
import { averageDrive, chooseSpots, demandAt, driveTimes, suggestMove } from '../src/core/placement.js';
import { compareTrips, planPatients } from '../src/core/placementStudy.js';
import { mainRoadNodes } from '../src/core/routing/graph.js';
import { buildSeedData } from '../src/core/seedData.js';
import { cityFromSeed } from '../src/core/story.js';
import { createCoverage } from '../src/http/coverageView.js';
import { roadShapes } from '../src/http/roadShapes.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { squareGraph } from './helpers.js';

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const candidates = mainRoadNodes(graph);
const at = (hour, dayType = 'weekday') => ({ clock: { dayType, startSeconds: hour * 3600 }, every: 40 });
const rows = driveTimes(graph, demandAt(graph, at(9)));

/** Runs until check(world) is true. */
function runUntil(g, world, check, limit = 20_000) {
  for (let i = 0; i < limit; i++) {
    if (check(world)) return world;
    world = tick(g, world).world;
  }
  return assert.fail('it never happened');
}

test('no single swap can improve the chosen spots', () => {
  const some = candidates.filter((_, i) => i % 8 === 0);
  const { spots, averageSeconds } = chooseSpots(rows, some, 3);
  assert.equal(new Set(spots).size, 3);
  for (let i = 0; i < 3; i++) {
    for (const other of some) assert.ok(averageDrive(rows, spots.with(i, other)) >= averageSeconds - 1e-6);
  }
  assert.ok(averageSeconds < averageDrive(rows, some.slice(0, 3)));
});

test('demand weights and the hour change the plan', () => {
  const patient = rows[0].nodeId;
  const onlyThere = driveTimes(graph, demandAt(graph, { ...at(9), weightOf: (id) => (id === patient ? 1 : 0) }));
  const { spots } = chooseSpots(onlyThere, candidates, 1);
  const nearest = Math.min(...candidates.map((id) => onlyThere[0].seconds.get(id) ?? Infinity));
  assert.equal(onlyThere[0].seconds.get(spots[0]), nearest);

  const spot = [candidates[0]];
  const night = averageDrive(driveTimes(graph, demandAt(graph, at(3))), spot);
  assert.ok(night < averageDrive(rows, spot), 'drives are shorter at night than at 09:00');
});

test('a move is suggested only when ambulances are busy and the gain is large enough', () => {
  const world = createWorld(graph, city);
  assert.equal(suggestMove(graph, world.ambulances, rows, candidates), null);
  const busy = world.ambulances.map((ambulance, i) => (i < 3 ? { ...ambulance, status: 'ON_SCENE' } : ambulance));
  const move = suggestMove(graph, busy, rows, candidates, 0);
  assert.ok(move.afterSeconds < move.beforeSeconds);
  assert.ok(busy.find(({ id }) => id === move.ambulanceId).status === 'AVAILABLE');
  const gain = move.beforeSeconds - move.afterSeconds;
  assert.ok(suggestMove(graph, busy, rows, candidates, gain - 0.01));
  assert.equal(suggestMove(graph, busy, rows, candidates, gain + 0.01), null);
  assert.equal(suggestMove(graph, busy.map((a) => ({ ...a, status: 'ON_SCENE' })), rows, candidates, 0), null);
});

test('a repositioning ambulance drives there, gets no corridor and parks', () => {
  const start = createWorld(graph, city);
  const { id } = start.ambulances[0];
  const moved = repositionAmbulance(graph, start, id, candidates[200]);
  assert.equal(moved.events[0].type, 'ROUTE_UPDATED');
  const world = runUntil(graph, moved.world, ({ ambulances, signals }) => {
    assert.ok(signals.every(({ corridorFor }) => corridorFor === null));
    return !ambulances[0].route;
  });
  assert.deepEqual([world.ambulances[0].nodeId, world.ambulances[0].status], [candidates[200], 'AVAILABLE']);
  assert.ok(world.simTime > 10);
});

test('a new call can take a moving ambulance, which first finishes its road', () => {
  const square = squareGraph();
  const setup = {
    ambulances: [{ id: 'a', code: 'AMB-1', nodeId: 'a' }],
    hospitals: [{ id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 }],
  };
  let { world } = repositionAmbulance(square, createWorld(square, setup), 'a', 'd');
  world = runUntil(square, world, ({ simTime }) => simTime >= 5); // on the road from a to b
  const before = world.ambulances[0].position;
  world = tick(square, createEmergency(square, world, { id: 'e', type: 'other', severity: 1, nodeId: 'c' }).world).world;
  const [ambulance] = world.ambulances;
  assert.equal(ambulance.status, 'TO_PATIENT');
  assert.deepEqual(ambulance.route.edgeIds, ['ab', 'bc']);
  assert.ok(Math.abs(ambulance.position[1] - before[1]) < 0.00002, 'it does not jump');
  assert.throws(() => repositionAmbulance(square, world, 'a', 'b'), RuleError);
  world = runUntil(square, world, ({ emergencies }) => emergencies[0].status === 'ON_SCENE');
  assert.ok(Math.abs(world.simTime - 22.2) < 0.5, `arrived at ${world.simTime}`);
});

test('the coverage view compares the same number of ambulances', () => {
  const roads = roadShapes(graph);
  const coverage = createCoverage(graph, roads);
  const world = createWorld(graph, city);
  const view = coverage(world);
  assert.equal(view.free, 6);
  assert.equal(view.planned.spots.length, 6);
  assert.equal(view.now.bands.length, roads.length);
  assert.ok(view.now.bands.every((band) => [0, 1, 2].includes(band)));
  assert.ok(view.planned.averageSeconds < view.now.averageSeconds);
  assert.deepEqual(coverage(world), view);
  const allBusy = { ...world, ambulances: world.ambulances.map((a) => ({ ...a, status: 'ON_SCENE' })) };
  assert.equal(coverage(allBusy).now, null);
});

test('spots are planned and tested on different patients', () => {
  const plan = planPatients(graph, { planning: 400, testing: 400, seed: 2027 });
  const places = [...plan.planning, ...plan.testing].map(({ nodeId }) => nodeId);
  assert.equal(new Set(places).size, 800);
  assert.deepEqual(plan, planPatients(graph, { planning: 400, testing: 400, seed: 2027 }));
});

test('slower trips are counted, not hidden', () => {
  const trips = (...totals) => totals.map((totalSeconds) => ({ totalSeconds, responseSeconds: 1 }));
  const { total } = compareTrips(trips(100, 100, 100), trips(70, 100, 115));
  assert.deepEqual([total.meanSaved, total.faster, total.same, total.slower], [5, 1, 1, 1]);
});

test('the website shows the saved experiment', async () => {
  const read = (path) => readFile(new URL(`../../${path}`, import.meta.url), 'utf8').then(JSON.parse);
  const study = await read('docs/placement.json');
  assert.deepEqual(await read('frontend/src/data/placement.json'), study);
  assert.ok(study.testPatients >= 300);
  assert.equal(study.randomLayouts, 20);
});
