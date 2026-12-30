// A dispatcher changes who goes to a patient, or cancels a call.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignmentOptions, cancelEmergency, reassign } from '../src/core/assignment.js';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { RuleError } from '../src/core/errors.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
// The roads are one-way (a -> b -> c -> d -> a), so amb1 is closest to a patient at c.
const setup = {
  ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'b' }, { id: 'amb2', code: 'AMB-2', nodeId: 'a' }],
  hospitals: [{ id: 'h1', name: 'Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 }],
};
const call = (world, id = 'e1', nodeId = 'c') => createEmergency(graph, world, { id, type: 'other', severity: 1, nodeId }).world;
const run = (world, seconds) => {
  let next = world;
  for (let i = 0; i < seconds * 10; i++) next = tick(graph, next).world;
  return next;
};
const ambulance = (world, id) => world.ambulances.find((item) => item.id === id);
const change = (world, changes) => reassign(graph, world, { emergencyId: 'e1', from: 'amb1', to: 'amb2', by: 'dispatcher', ...changes });
const cancel = (world) => cancelEmergency(graph, world, { emergencyId: 'e1', reason: 'duplicate', by: 'dispatcher' });

test('the options are the free ambulances and the one that drives now, fastest first', () => {
  const world = run(call(createWorld(graph, setup)), 1);
  const options = assignmentOptions(graph, world, 'e1');
  assert.deepEqual(options.map(({ ambulanceId, current, recommended }) => [ambulanceId, current, recommended]), [['amb1', true, true], ['amb2', false, false]]);
  assert.ok(options[0].seconds < options[1].seconds);
  const offDuty = { ...world, ambulances: world.ambulances.map((item) => (item.id === 'amb2' ? { ...item, duty: 'OFF' } : item)) };
  assert.equal(assignmentOptions(graph, offDuty, 'e1').length, 1);
});

test('another ambulance takes the call, and the first one is free again', () => {
  const before = run(call(createWorld(graph, setup)), 3);
  const { world, events } = change(before);
  assert.equal(ambulance(before, 'amb1').status, 'TO_PATIENT', 'the old world stays as it was');
  assert.deepEqual([ambulance(world, 'amb1').status, ambulance(world, 'amb1').emergencyId], ['AVAILABLE', null]);
  assert.deepEqual([ambulance(world, 'amb2').status, ambulance(world, 'amb2').emergencyId], ['TO_PATIENT', 'e1']);
  assert.deepEqual(events.map(({ type }) => type), ['EMERGENCY_UPDATED', 'ROUTE_UPDATED', 'ROUTE_UPDATED']);
  const [emergency] = world.emergencies;
  assert.equal(emergency.times.assigned, before.emergencies[0].times.assigned, 'the patient has waited since the first one');
  assert.equal(emergency.reassigned.length, 1);
  assert.equal(world.hospitals[0].freeBeds, 1, 'the bed stays reserved');

  // The first one ends at the next crossing, and the trip goes on to the end.
  const later = run(world, 12);
  assert.deepEqual([ambulance(later, 'amb1').route, ambulance(later, 'amb1').nodeId], [null, 'c']);
  assert.equal(run(world, 260).emergencies.length, 0);
});

test('two dispatchers cannot both decide, and nobody gets two calls', () => {
  const world = run(call(createWorld(graph, setup)), 1);
  const changed = change(world).world;
  assert.throws(() => change(changed), RuleError, 'the second one still saw amb1');
  assert.throws(() => change(world, { to: 'amb1' }), RuleError);
  assert.throws(() => change(world, { to: 'nobody' }), RuleError);
  const both = run(call(world, 'e2'), 1);
  assert.equal(ambulance(both, 'amb2').emergencyId, 'e2');
  assert.throws(() => change(both), /not free/);
  const calls = both.ambulances.map(({ emergencyId }) => emergencyId);
  assert.equal(new Set(calls).size, calls.length);
});

test('a cancelled call frees the ambulance and the bed, and the next patient gets them', () => {
  const single = { ...setup, ambulances: setup.ambulances.slice(0, 1) };
  let world = run(call(createWorld(graph, single)), 1);
  world = call(world, 'e2');
  assert.equal(run(world, 1).emergencies[1].status, 'WAITING');
  const { world: after, events } = cancel(world);
  assert.equal(events[0].emergency.status, 'CANCELLED');
  assert.deepEqual(events[0].emergency.cancelled, { reason: 'duplicate', by: 'dispatcher', simTime: world.simTime });
  assert.equal(after.hospitals[0].freeBeds, 2);
  assert.equal(run(after, 1).emergencies[0].status, 'TO_PATIENT');
  assert.throws(() => cancel(after), /already closed/);
});

test('a call without an ambulance can be cancelled, one with help at the patient cannot', () => {
  const alone = call(createWorld(graph, { ...setup, ambulances: [] }));
  assert.deepEqual(assignmentOptions(graph, alone, 'e1'), []);
  assert.equal(cancel(alone).world.emergencies.length, 0);
  const world = run(call(createWorld(graph, setup)), 30);
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  for (const act of [() => cancel(world), () => change(world), () => assignmentOptions(graph, world, 'e1')]) assert.throws(act, /already reached/);
});

test('the phone of a driver never gets a made-up route after losing a call', () => {
  const start = createWorld(graph, setup);
  start.ambulances[0] = { ...start.ambulances[0], duty: 'ON', mode: 'GPS', fresh: true };
  const world = run(call(start), 1);
  assert.equal(world.emergencies[0].ambulanceId, 'amb1');
  const after = change(world).world;
  assert.deepEqual([ambulance(after, 'amb1').route, ambulance(after, 'amb1').position], [null, ambulance(world, 'amb1').position]);
});
