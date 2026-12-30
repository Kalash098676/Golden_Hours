// Other routes, the expected wait at signals, and the buttons of a driver with a phone.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addCongestion, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { RuleError } from '../src/core/errors.js';
import { finishStep } from '../src/core/gps.js';
import { chooseRoute, routeOptions } from '../src/core/routing/alternatives.js';
import { buildSeedData } from '../src/core/seedData.js';
import { createSignal, cycleSeconds, DEFAULT_TIMINGS, isGreenFor, stepSignal } from '../src/core/signals/controller.js';
import { averageWait } from '../src/core/signals/delay.js';
import { cityFromSeed } from '../src/core/story.js';
import { loadGraphWithPredictions, readDataFile } from '../src/loadGraph.js';
import { squareGraph } from './helpers.js';

const graph = await loadGraphWithPredictions();
const city = cityFromSeed(buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42));
const run = (map, world, ticks) => {
  let next = world;
  for (let i = 0; i < ticks; i++) next = tick(map, next).world;
  return next;
};

test('the expected wait is what the real signal gives on average', () => {
  const ticks = cycleSeconds(DEFAULT_TIMINGS) * 10;
  for (const phase of [0, 1]) {
    let signal = createSignal('J');
    const green = [];
    for (let i = 0; i < 2 * ticks; i++) { green.push(isGreenFor(signal, phase)); signal = stepSignal(signal); }
    let total = 0;
    for (let start = 0; start < ticks; start++) total += green.indexOf(true, start) - start;
    assert.ok(Math.abs(total / ticks / 10 - averageWait(DEFAULT_TIMINGS, phase)) < 0.1);
  }
});

/** Calls from all over the map, each with an ambulance on its way. */
function* trips(severity) {
  const nodes = [...graph.nodes.keys()];
  for (let i = 0; i < 12; i++) {
    const { world } = createEmergency(graph, createWorld(graph, city), { id: 'e1', type: 'other', severity, nodeId: nodes[Math.floor((i * nodes.length) / 12)] });
    const driving = run(graph, world, 5);
    if (driving.emergencies[0]?.status === 'TO_PATIENT') yield driving;
  }
}

test('other routes are real, different, end at the patient, and can be chosen', () => {
  let chosen = 0;
  for (const world of trips(3)) {
    const [current, ...others] = routeOptions(graph, world, 'e1');
    assert.equal(current.current, true);
    assert.ok(others.length <= 2);
    for (const option of others) {
      const edges = option.edgeIds.map((id) => graph.edges.get(id));
      edges.slice(1).forEach((edge, i) => assert.equal(edge.from, edges[i].to, 'the roads are connected'));
      assert.equal(edges.at(-1).to, world.emergencies[0].nodeId);
      assert.ok(option.edgeIds.includes(option.via) && !current.edgeIds.includes(option.via));
      assert.ok(option.seconds >= current.seconds - 1e-6 && option.seconds <= current.seconds * 1.6);
      assert.ok(option.signals.seconds >= 0 && (option.signals.signals > 0 || option.signals.seconds === 0));
      const next = chooseRoute(graph, world, { emergencyId: 'e1', via: option.via, by: 'sam' }).world;
      const id = world.emergencies[0].ambulanceId;
      assert.deepEqual(next.ambulances.find((item) => item.id === id).route.edgeIds, option.edgeIds);
      // It lasts: the engine does not change back by itself, and the ambulance arrives.
      let later = next;
      for (let i = 0; i < 40 && later.emergencies[0].status === 'TO_PATIENT'; i++) later = run(graph, later, 200);
      assert.notEqual(later.emergencies[0].status, 'TO_PATIENT');
      assert.deepEqual(later.emergencies[0].reroutes, []);
      chosen += 1;
    }
  }
  assert.ok(chosen >= 3, `${chosen} routes were chosen`);
});

test('a critical patient has no expected wait at signals', () => {
  for (const world of trips(1)) for (const { signals } of routeOptions(graph, world, 'e1')) assert.equal(signals.seconds, 0);
});

test('without a driving ambulance there is nothing to choose', () => {
  const { world } = createEmergency(graph, createWorld(graph, { ...city, ambulances: [] }), { id: 'e1', type: 'other', severity: 1, nodeId: [...graph.nodes.keys()][0] });
  assert.throws(() => routeOptions(graph, world, 'e1'), RuleError);
  assert.throws(() => routeOptions(graph, world, 'none'), RuleError);
});

test('a driver with a phone finishes each step once', () => {
  const square = squareGraph();
  const start = createWorld(square, {
    ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a', duty: 'ON', mode: 'GPS', fresh: true }],
    hospitals: [{ id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 1, freeBeds: 1 }],
  });
  let world = run(square, createEmergency(square, start, { id: 'e1', type: 'other', severity: 2, nodeId: 'c' }).world, 2);
  const press = (status) => { world = run(square, finishStep(square, world, { ambulanceId: 'a1', status }).world, 1); };
  assert.throws(() => press('ON_SCENE'), /already done/);
  press('TO_PATIENT');
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  assert.throws(() => press('TO_PATIENT'), /already done/, 'a second tap changes nothing');
  world = run(square, world, 20);
  assert.equal(world.emergencies[0].status, 'ON_SCENE', 'the phone has not moved, so nothing happens by itself');
  press('ON_SCENE');
  assert.equal(world.emergencies[0].status, 'TO_HOSPITAL');
  press('TO_HOSPITAL');
  assert.equal(world.emergencies.length, 0);
  assert.throws(() => press('TO_HOSPITAL'), RuleError);

  // An old press never counts for the next patient.
  world = run(square, createEmergency(square, world, { id: 'e2', type: 'other', severity: 2, nodeId: 'c' }).world, 5);
  assert.equal(world.emergencies[0].status, 'TO_PATIENT');
});

test('the button is refused far away, and when the simulator drives', () => {
  const setup = (mode, position) => {
    const world = createWorld(graph, { ambulances: [{ ...city.ambulances[0], duty: 'ON', mode, fresh: true }] });
    const far = [...graph.nodes.values()].at(-1);
    const next = run(graph, createEmergency(graph, world, { id: 'e1', type: 'other', severity: 2, nodeId: far.id }).world, 2);
    if (position) next.ambulances[0].position = position;
    return () => finishStep(graph, next, { ambulanceId: city.ambulances[0].id, status: 'TO_PATIENT' });
  };
  assert.throws(setup('DEMO'), /simulator/);
  assert.throws(setup('GPS'), /500 metres/);
  const far = [...graph.nodes.values()].at(-1);
  assert.doesNotThrow(setup('GPS', [far.lat, far.lon]));
});

test('a new jam on a chosen route still changes it', () => {
  for (const world of trips(3)) {
    const option = routeOptions(graph, world, 'e1')[1];
    if (!option) continue;
    const { world: next } = chooseRoute(graph, world, { emergencyId: 'e1', via: option.via, by: 'sam' });
    const edge = graph.edges.get(option.via);
    const { world: jammed } = addCongestion(graph, next, { id: 'j', position: edge.geometry[0], radiusMeters: 60, multiplier: 10, durationSeconds: 3600 });
    const later = run(graph, jammed, 60).emergencies[0];
    if (later.reroutes.length > 0) return;
  }
  assert.fail('no route was changed');
});
