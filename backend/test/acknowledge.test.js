// A crew has to say that it takes a call. If it does not, the next one is asked, and then a person decides.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignmentOptions, cancelEmergency, reassign } from '../src/core/assignment.js';
import { knownFreeBeds, reportBeds } from '../src/core/beds.js';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { ANSWER_SECONDS, answerOffer, DECLINE_REASONS } from '../src/core/offers.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { findProblems } from '../src/monitor.js';
import { visibleTo } from '../src/ws/visibility.js';
import { DECLINE_REASONS as PAGE_REASONS } from '../../frontend/src/labels.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const JOB = 'f'.repeat(24);
const PLACES = { a1: ['b', [0, 0.001]], a2: ['a', [0, 0]], a3: ['d', [0.001, 0]] }; // the patient is at c, so a1 is closest
const hospital = { id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };

function empty({ ids = ['a1', 'a2'], radio = false, mustAccept = true } = {}) {
  const fleet = ids.map((id) => ({ id, code: id.toUpperCase(), homeNodeId: PLACES[id][0], duty: 'ON', mode: 'GPS', radio }));
  let { world } = atRealTime({ ...createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals: [hospital] }), ...(mustAccept && { mustAccept }) }, NOW);
  ({ world } = reportBeds(world, 'h', 2));
  for (const id of ids) world = stayAt(graph, world, id, PLACES[id][1]);
  return world;
}
const next = (world) => { const result = tick(graph, world, { isolate: true }); assert.deepEqual(result.failures, []); return result.world; };
const start = (options) => next(createEmergency(graph, empty(options), { id: JOB, type: 'other', severity: 1, nodeId: 'c' }).world);
const after = (world, seconds) => next(atRealTime(world, world.simTime + seconds).world);
const call = (world) => world.emergencies[0];
const answer = (world, change) => answerOffer(world, { emergencyId: JOB, ambulanceId: call(world).ambulanceId, by: 'crew', ...change }).world;
const problems = (world) => findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 });

test('a call is offered, and the crew accepts it once', () => {
  let world = start();
  assert.deepEqual([call(world).ambulanceId, call(world).status, call(world).offer], ['a1', 'TO_PATIENT', { ambulanceId: 'a1', at: NOW }]);
  world = answer(world, { accept: true });
  assert.deepEqual(call(world).offer, { ambulanceId: 'a1', at: NOW, acceptedAt: NOW, acceptedBy: 'crew' });
  assert.deepEqual(answerOffer(world, { emergencyId: JOB, ambulanceId: 'a1', accept: true, by: 'crew' }).events, [], 'a second tap changes nothing');
  world = after(world, 10 * ANSWER_SECONDS);
  assert.equal(call(world).ambulanceId, 'a1');
  assert.throws(() => answer(world, { accept: false, reason: 'other' }), /dispatcher/);
});

test('a crew that declines is asked only once, and the next one gets the call', () => {
  const world = next(answer(start(), { accept: false, reason: 'vehicle_problem' }));
  assert.deepEqual([call(world).ambulanceId, call(world).status], ['a2', 'TO_PATIENT']);
  assert.deepEqual(call(world).declined, [{ ambulanceId: 'a1', reason: 'vehicle_problem', at: NOW }]);
  assert.deepEqual([world.ambulances[0].status, world.ambulances[0].emergencyId, world.ambulances[0].goalId], ['AVAILABLE', null, null]);
  assert.equal(knownFreeBeds(world, world.hospitals[0]), 1, 'one bed for one patient');
  assert.throws(() => answer(start(), { accept: false, reason: 'no time' }), /reason/i);
  assert.deepEqual(Object.keys(PAGE_REASONS), DECLINE_REASONS);
});

test('silence moves the call on, and the answer of the first crew then comes too late', () => {
  let world = after(start(), ANSWER_SECONDS - 1);
  assert.equal(call(world).ambulanceId, 'a1');
  world = after(world, 1);
  assert.deepEqual([call(world).ambulanceId, call(world).declined[0].reason, call(world).offer.at], ['a2', 'no_answer', NOW + ANSWER_SECONDS]);
  assert.throws(() => answerOffer(world, { emergencyId: JOB, ambulanceId: 'a1', accept: true, by: 'crew' }), /not your current job/);
});

test('the last ambulance keeps the call, and a person has to phone the crew', () => {
  let world = after(after(start(), ANSWER_SECONDS), ANSWER_SECONDS);
  assert.deepEqual([call(world).ambulanceId, call(world).offer.late], ['a2', true]);
  assert.ok(problems(world).has('answer'));
  world = answer(world, { accept: true, by: 'dispatcher' });
  assert.ok(!problems(world).has('answer'));
});

test('when everybody declined, a person decides, and may ask the same crew again', () => {
  let world = next(answer(next(answer(start(), { accept: false, reason: 'other' })), { accept: false, reason: 'other' }));
  assert.deepEqual([call(world).status, call(world).ambulanceId, call(world).askPerson], ['WAITING', null, true]);
  assert.ok(problems(world).has('nobody'));
  assert.equal(call(after(world, 300)).status, 'WAITING');
  assert.equal(assignmentOptions(graph, world, JOB).length, 2);
  world = next(reassign(graph, world, { emergencyId: JOB, from: null, to: 'a1', by: 'staff' }).world);
  assert.deepEqual([call(world).ambulanceId, call(world).askPerson, call(world).offer.by], ['a1', undefined, 'staff']);
  world = after(world, ANSWER_SECONDS);
  assert.deepEqual([call(world).ambulanceId, call(world).offer.late], ['a1', true], 'the program does not undo what a person decided');
});

test('after three crews nobody else is asked by the program', () => {
  let world = start({ ids: ['a1', 'a2', 'a3'] });
  for (let i = 0; i < 3; i++) world = next(answer(world, { accept: false, reason: 'crew_busy' }));
  assert.deepEqual([call(world).declined.length, call(world).askPerson], [3, true]);
});

test('a crew without a phone has to be called at once', () => {
  const world = start({ radio: true });
  assert.deepEqual([call(world).offer.radio, call(world).offer.late], [true, true]);
  assert.ok(problems(world).has('answer'));
  assert.equal(call(after(world, ANSWER_SECONDS)).ambulanceId, 'a1');
});

test('a crew that drove without tapping keeps its patient', () => {
  let world = start();
  world = next(stayAt(graph, world, 'a1', [0.001, 0.001]));
  assert.equal(call(world).status, 'ON_SCENE');
  world = after(world, 5 * ANSWER_SECONDS);
  assert.equal(call(world).ambulanceId, 'a1');
  assert.ok(!problems(world).has('answer'));
});

test('a cancelled call frees the ambulance that was asked', () => {
  const { world } = cancelEmergency(graph, start(), { emergencyId: JOB, reason: 'false_alarm', by: 'staff' });
  assert.deepEqual([world.emergencies.length, world.ambulances[0].status, knownFreeBeds(world, world.hospitals[0])], [0, 'AVAILABLE', 2]);
});

test('after a restart the crew gets the whole time again', () => {
  const world = start();
  const fleet = [{ id: 'a1', code: 'A1', homeNodeId: 'b', duty: 'ON', mode: 'GPS' }];
  const { world: fresh } = atRealTime({ ...createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals: [hospital] }), mustAccept: true }, NOW + 500);
  const restored = restoreWorld(graph, fresh, takeSnapshot(world), [call(world)]).world;
  assert.deepEqual(call(restored).offer, { ambulanceId: 'a1', at: NOW + 500 });
});

test('a driver sees the own question, but not who declined before', () => {
  const world = next(answer(start(), { accept: false, reason: 'other' }));
  const { payload } = visibleTo({ role: 'driver', ambulanceId: 'a2' }, { type: 'emergency.updated', payload: { ...call(world), askPerson: true } });
  assert.equal(payload.offer.ambulanceId, 'a2');
  assert.deepEqual([payload.declined, payload.askPerson], [undefined, undefined]);
});

test('without the setting nothing is asked, as in the simulation', () => {
  const world = after(start({ mustAccept: false }), 10 * ANSWER_SECONDS);
  assert.deepEqual([call(world).ambulanceId, call(world).offer], ['a1', undefined]);
});
