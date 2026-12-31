// With real ambulances, one call that cannot go on must not stop the others.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelEmergency } from '../src/core/assignment.js';
import { atRealTime, createEmergency, createWorld, moveByGps } from '../src/core/engine.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { findProblems } from '../src/monitor.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const NOW = 1_800_000_000;
function setup() {
  const fleet = ['a1', 'a2'].map((id) => ({ id, code: id, homeNodeId: 'a', duty: 'ON', mode: 'GPS' }));
  let { world } = atRealTime(createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals: [hospital] }), NOW);
  for (const { id } of fleet) ({ world } = moveByGps(graph, world, id, [0, 0]));
  return world;
}
const call = (world, id, severity = 3) => createEmergency(graph, world, { id, type: 'other', severity, nodeId: 'c' }).world;
const spoil = (world, id, changes) => ({ ...world, emergencies: world.emergencies.map((item) => (item.id === id ? { ...item, ...changes } : item)) });

function runnerFor(world, options = {}) {
  let now = world.simTime;
  const seen = { problems: [], events: [], states: 0 };
  const runner = createSimRunner({
    graph, world, realOnly: true, clock: { now: () => now }, onError: assert.fail, onProblem: (error) => seen.problems.push(error.message),
    onState() { seen.states += 1; }, onEvents: (events) => seen.events.push(...events), ...options,
  });
  return { runner, seen, seconds(count) { for (let i = 0; i < count * 10; i++) { now += 0.1; runner.step(100); } } };
}
const find = (runner, id) => runner.getWorld().emergencies.find((item) => item.id === id);
const alerts = (world) => [...findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).keys()];

test('a call at an unknown place is set aside, and the call beside it gets an ambulance', () => {
  const { runner, seen, seconds } = runnerFor(spoil(call(call(setup(), 'bad', 1), 'good'), 'bad', { nodeId: 'gone' }));
  seconds(30);
  assert.equal(find(runner, 'good').status, 'TO_PATIENT');
  assert.deepEqual([find(runner, 'bad').status, find(runner, 'bad').problems], ['WAITING', ['dispatch']]);
  assert.deepEqual(alerts(runner.getWorld()), ['stuck']);
  assert.equal(seen.problems.length, 1, 'written to the log once and not ten times a second');
  assert.ok(seen.events.some(({ emergency }) => emergency?.problems?.length > 0), 'the dispatcher is told');
  runner.change((world) => cancelEmergency(graph, world, { emergencyId: 'bad', reason: 'not_needed', by: 'x' }));
  assert.deepEqual(alerts(runner.getWorld()), []);
});

test('a call that works again loses its mark', () => {
  const { runner, seconds } = runnerFor(spoil(call(setup(), 'job'), 'job', { nodeId: 'gone' }));
  seconds(1);
  runner.change((world) => ({ world: spoil(world, 'job', { nodeId: 'c' }), events: [] }));
  seconds(6);
  assert.deepEqual([find(runner, 'job').status, find(runner, 'job').problems], ['TO_PATIENT', []]);
});

test('a trip whose hospital is gone stays as it was, and the others go on', () => {
  const first = runnerFor(call(setup(), 'bad', 1));
  first.seconds(1);
  const broken = spoil(call(first.runner.getWorld(), 'good'), 'bad', { hospitalId: 'closed' });
  const { runner, seconds } = runnerFor(broken);
  seconds(1);
  for (const id of ['a1', 'a2']) {
    runner.change((world) => ({ world: stayAt(graph, world, id, [0.001, 0.001]), events: [] }));
  }
  seconds(1);
  for (const position of [[0.001, 0.0002], [0.001, 0]]) {
    for (const id of ['a1', 'a2']) runner.change((world) => ({ world: stayAt(graph, world, id, position), events: [] }));
    seconds(2);
  }
  assert.equal(find(runner, 'good'), undefined, 'the good trip is complete');
  assert.deepEqual([find(runner, 'bad').status, find(runner, 'bad').problems], ['ON_SCENE', ['move']]);
  assert.equal(runner.getWorld().ambulances.find(({ emergencyId }) => emergencyId === 'bad').status, 'ON_SCENE');
});

test('a message that cannot be made does not stop the calls', () => {
  const { runner, seen, seconds } = runnerFor(call(setup(), 'job'), { onState() { throw new Error('no message'); } });
  seconds(3);
  assert.equal(find(runner, 'job').status, 'TO_PATIENT');
  assert.deepEqual(seen.problems, ['no message']);
});

test('a simulation still stops loudly, so that a mistake is not hidden', () => {
  const world = createWorld(graph, { ambulances: [{ id: 'a1', code: 'A', nodeId: 'a' }], hospitals: [hospital] });
  const runner = createSimRunner({ graph, world: spoil(call(world, 'bad'), 'bad', { nodeId: 'gone' }), onState() {}, onEvents() {} });
  assert.throws(() => runner.step(100), /gone/);
});

test('after a restart a damaged call is reported, and the others go on', () => {
  const before = call(call(setup(), 'bad'), 'good');
  const saved = takeSnapshot(before);
  saved.emergencies = saved.emergencies.map((item) => (item.id === 'bad' ? { ...item, times: null } : item));
  const { world, lostIds } = restoreWorld(graph, setup(), saved, []);
  assert.deepEqual([world.emergencies.map(({ id }) => id), lostIds], [['good'], ['bad']]);
});

test('drivers do not get the internal mark', () => {
  const message = { type: 'emergency.updated', payload: { id: 'x', ambulanceId: 'a1', problems: ['move'] } };
  assert.deepEqual(visibleTo({ role: 'driver', ambulanceId: 'a1' }, message).payload, { id: 'x', ambulanceId: 'a1' });
});
