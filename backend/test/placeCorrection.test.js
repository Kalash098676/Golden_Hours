// A wrong place is corrected on the call itself, so it keeps its ambulance and its waiting time.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { hidePatient } from '../src/core/patientData.js';
import { correctPlace } from '../src/core/placeCorrection.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const change = { emergencyId: 'e', pin: [0.0011, 0.0001], nodeId: 'd', by: 'dina' };
const start = createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a' }] });
const called = createEmergency(graph, start, { id: 'e', type: 'cardiac', severity: 1, nodeId: 'b' }).world;
const driving = tick(graph, called).world;

test('the ambulance on its way gets a new route, and the call stays the same call', () => {
  assert.equal(driving.emergencies[0].status, 'TO_PATIENT');
  let { world, events } = correctPlace(graph, driving, change);
  const [call] = world.emergencies;
  assert.deepEqual([call.nodeId, call.pin, call.ambulanceId, call.times.created], ['d', change.pin, 'a1', driving.emergencies[0].times.created]);
  assert.equal(world.ambulances[0].route.edgeIds.at(-1), 'cd');
  assert.deepEqual(events.map(({ type }) => type), ['EMERGENCY_UPDATED', 'ROUTE_UPDATED']);
  assert.equal(call.placeChanges[0].by, 'dina');
  for (let i = 0; i < 600 && world.emergencies[0].status === 'TO_PATIENT'; i++) ({ world } = tick(graph, world));
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  assert.equal(world.ambulances[0].nodeId, 'd', 'it went to the right place');
  assert.throws(() => correctPlace(graph, world, change), /already reached/);
});

test('a call that waits, a closed one, and shadow mode', () => {
  assert.equal(correctPlace(graph, called, change).world.emergencies[0].nodeId, 'd');
  assert.throws(() => correctPlace(graph, start, change), /closed/);
  assert.throws(() => correctPlace(graph, { ...called, shadow: true }, change), /record it again/);
});

test('with a real patient: the exact place stays hidden, an empty address keeps the old one, and a restart keeps the correction', () => {
  const fleet = startingFleet([{ id: 'a1', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true);
  const fresh = () => atRealTime(createWorld(graph, { ambulances: fleet }), 1_800_000_000).world;
  const real = createEmergency(graph, stayAt(graph, fresh(), 'a1', [0, 0]), { id: 'e', type: 'other', severity: 1, nodeId: 'b', pin: [0, 0.001], place: { address: 'Fake Road 1' } }).world;
  const { world } = correctPlace(graph, real, change);
  const [call] = world.emergencies;
  assert.deepEqual(call.place, { address: 'Fake Road 1' });
  assert.deepEqual(correctPlace(graph, real, { ...change, place: { address: 'Fake Road 2' } }).world.emergencies[0].place, { address: 'Fake Road 2' });
  const seen = JSON.stringify(hidePatient(call));
  assert.equal(seen.includes('0.0011') || seen.includes('Fake Road'), false);
  // The state was saved before the correction, the call after it.
  const restored = restoreWorld(graph, fresh(), JSON.parse(JSON.stringify(takeSnapshot(real))), [call]).world;
  assert.equal(restored.emergencies[0].nodeId, 'd');
});
