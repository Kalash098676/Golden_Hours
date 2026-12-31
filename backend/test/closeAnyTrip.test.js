// A phone that was left at the scene looks like a normal trip. Only a person can know better.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { closeTrip } from '../src/core/assignment.js';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { createEmergencyRepository } from '../src/db/repositories/emergencies.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };

/** An ambulance that is with its patient. Its phone still answers, and a hospital has a bed. */
function atPatient({ real = true } = {}) {
  let world = createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a', duty: 'ON', mode: 'GPS' }], hospitals: [hospital] });
  if (real) world = atRealTime(world, NOW).world;
  world = stayAt(graph, world, 'amb', [0, 0]);
  world = createEmergency(graph, world, { id: 'f'.repeat(24), type: 'other', severity: 1, nodeId: 'c' }).world;
  world = tick(graph, world).world;
  world.ambulances[0].status = 'TO_HOSPITAL';
  world.emergencies[0].status = 'TO_HOSPITAL';
  return world;
}
const order = { emergencyId: 'f'.repeat(24), outcome: 'arrived', by: 'staff' };

test('a trip that seems to go on normally can be closed with a reason, and the reason is kept', () => {
  const world = atPatient();
  assert.throws(() => closeTrip(world, order), /reason/i);
  const { world: next, events } = closeTrip(world, { ...order, reason: 'phone_left' });
  const { emergency } = events.find(({ type }) => type === 'EMERGENCY_UPDATED');
  assert.deepEqual([emergency.status, emergency.closed], ['INTERRUPTED', { outcome: 'arrived', reason: 'phone_left', by: 'staff', simTime: NOW }]);
  assert.deepEqual([next.emergencies.length, next.ambulances[0].status, next.ambulances[0].emergencyId], [0, 'AVAILABLE', null]);
});

test('in the simulation a normal trip still ends by itself', () => {
  assert.throws(() => closeTrip(atPatient({ real: false }), { ...order, reason: 'phone_left' }), /going on normally/);
});

test('the server takes only the reasons on the list, so no patient details end up there', async (t) => {
  const runner = createSimRunner({ graph, world: atPatient(), realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({ graph, runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {} }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const close = async (body) => (await fetch(`http://127.0.0.1:${server.address().port}/api/emergencies/${order.emergencyId}/close`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', role: 'dispatcher' })}` },
  })).status;
  for (const reason of ['Mrs Test, flat 4', '', 5, null]) assert.equal(await close({ outcome: 'arrived', reason }), 400);
  assert.equal(await close({ outcome: 'arrived' }), 409);
  assert.equal(await close({ outcome: 'arrived', reason: 'steps_not_pressed' }), 204);
});

test('a real call is dated by when it came in, not by when it could be saved', async () => {
  const saved = [];
  const { save } = createEmergencyRepository({ collection: () => ({ updateOne: async (filter, update) => saved.push(update.$setOnInsert.createdAt) }) });
  const call = { id: 'f'.repeat(24), times: { created: NOW } };
  await save({ ...call, realTime: true }, 'run');
  await save({ ...call, realTime: true, timesEstimated: true }, 'run');
  await save({ ...call, times: { created: 12 } }, 'run');
  assert.equal(saved[0].getTime(), NOW * 1000);
  for (const time of saved.slice(1)) assert.ok(Math.abs(time - Date.now()) < 5000, 'simulated or estimated: the time of saving, as before');
});
