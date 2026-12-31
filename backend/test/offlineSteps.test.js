// A phone without network keeps the steps that its driver pressed, and sends them later. Each counts once, in order,
// and with the time when it was pressed.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessPatient } from '../src/core/condition.js';
import { atRealTime, createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { finishStep } from '../src/core/gps.js';
import { startingFleet } from '../src/core/restore.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const JOB = 'f'.repeat(24);
const hospital = { id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const next = (world) => tick(graph, world, { isolate: true }).world;
const press = (world, status, agoSeconds, emergencyId = JOB) => finishStep(graph, world, { ambulanceId: 'a1', status, emergencyId, agoSeconds }).world;
const code = (expected) => (error) => error.code === expected;

/** The call came in at NOW, and now it is 10 minutes later. */
function start() {
  const fleet = startingFleet([{ id: 'a1', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true);
  let { world } = atRealTime(createWorld(graph, { ambulances: fleet, hospitals: [hospital] }), NOW);
  world = stayAt(graph, world, 'a1', [0, 0]);
  world = next(createEmergency(graph, world, { id: JOB, type: 'other', severity: 2, nodeId: 'c' }).world);
  return next(atRealTime(world, NOW + 600).world);
}

test('steps that arrive late keep the time when they were pressed', () => {
  let world = next(press(start(), 'TO_PATIENT', 400));
  world = next(press(world, 'ON_SCENE', 150));
  const [call] = world.emergencies;
  assert.deepEqual([call.status, call.times.atPatient, call.times.leftScene], ['TO_HOSPITAL', NOW + 200, NOW + 450]);
});

test('a wrong clock never puts a step before the one before it, or into the future', () => {
  const [call] = next(press(start(), 'TO_PATIENT', 5000)).emergencies;
  assert.equal(call.times.atPatient, call.times.assigned);
});

test('the answers tell a phone what to do with each step', () => {
  let world = start();
  assert.throws(() => press(world, 'ON_SCENE', 0), code('TOO_EARLY'), 'the one before it has to come first');
  world = press(world, 'TO_PATIENT', 60);
  assert.throws(() => press(world, 'ON_SCENE', 30), code('TOO_EARLY'), 'the server has not taken the first one yet');
  world = next(world);
  assert.throws(() => press(world, 'TO_PATIENT', 60), code('STEP_DONE'), 'sent twice');
  assert.throws(() => press(world, 'ON_SCENE', 0, 'another call'), code('CALL_OVER'));
});

test('a late step counts although the phone is somewhere else by now, a new one does not', () => {
  const far = moveByGps(graph, start(), 'a1', [0.02, 0.02]).world;
  assert.throws(() => press(far, 'TO_PATIENT', 0), /500 metres/);
  assert.equal(next(press(far, 'TO_PATIENT', 60)).emergencies[0].status, 'ON_SCENE');
});

test('the condition of the patient can come late, but not before its step', () => {
  const world = start();
  const assess = (current) => assessPatient(current, { emergencyId: JOB, ambulanceId: 'a1', severity: 3, reason: null, by: 'crew', at: '2027-01-15T08:05:00.000Z', agoSeconds: 100 });
  assert.throws(() => assess(world), code('TOO_EARLY'));
  const after = assess(next(press(world, 'TO_PATIENT', 200))).world;
  assert.equal(after.emergencies[0].severityLog[0].simTime, NOW + 500);
  assert.deepEqual(assess(after).events, [], 'sent twice');
});
