// The crew has to get the exact place of the patient, not the nearest crossing.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { confirmAmbulance, setDuty, startGps } from '../src/core/duty.js';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { finishStep } from '../src/core/gps.js';
import { restoreWorld, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { visibleTo } from '../src/ws/visibility.js';
import { eventMessage } from '../src/ws/messages.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const PIN = [0.001, 0.00325]; // 250 m east of the crossing c
const run = (world, seconds = 1) => { for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world)); return world; };
const city = () => createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] });
const withPhone = () => setDuty(startGps(graph, confirmAmbulance(city(), 'amb').world, 'amb', [0, 0]).world, 'amb', true).world;
const details = { address: 'Fake House 7, 2nd Cross', landmark: 'opposite the test bakery', floor: '3', access: 'Lift is broken' };
const callAt = (world, more) => run(createEmergency(graph, world, { id: 'job', type: 'other', severity: 1, nodeId: 'c', ...more }).world);

async function serve(t) {
  const [events, audited] = [[], []];
  const runner = createSimRunner({ graph, world: withPhone(), onState() {}, onEvents: (list) => events.push(...list), onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {}, emergencies: { newId: () => 'a'.repeat(24) }, audit: { record: (entry) => audited.push(entry), list: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const post = async (body) => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/emergencies`, {
      method: 'POST', body: JSON.stringify({ position: PIN, type: 'other', severity: 1, ...body }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'staff', role: 'dispatcher' })}` },
    });
    return { status: answer.status, body: await answer.json() };
  };
  return { post, events, audited, runner };
}

test('a pin 250 m from a road reaches the driver unchanged, with all details', async (t) => {
  const { post, events, audited, runner } = await serve(t);
  const { status, body } = await post({ ...details, landmark: '  opposite the test bakery ' });
  assert.equal(status, 201);
  assert.deepEqual([body.pin, body.nodeId, body.position, body.pinMeters], [PIN, 'c', [0.001, 0.001], 250]);
  runner.step(100);
  const update = events.filter(({ type }) => type === 'EMERGENCY_UPDATED').at(-1);
  const { payload } = visibleTo({ role: 'driver', ambulanceId: 'amb' }, eventMessage(graph, update));
  assert.deepEqual([payload.pin, payload.place], [PIN, details]);
  assert.equal(visibleTo({ role: 'driver', ambulanceId: 'other' }, eventMessage(graph, update)), null);
  assert.ok(!JSON.stringify(audited).includes('bakery'), 'the activity log does not hold the address');
});

test('details are optional, short, and only text', async (t) => {
  const { post } = await serve(t);
  assert.equal((await post({})).body.place, undefined);
  assert.equal((await post({ floor: '  ' })).body.place, undefined);
  for (const wrong of [{ address: 5 }, { access: 'x'.repeat(201) }, { name: 'Somebody' }]) assert.equal((await post(wrong)).status, 400);
  assert.equal((await post({ access: 'gate\u0000 2\nring twice' })).body.place.access, 'gate 2 ring twice');
});

test('the crew has arrived at the pin, not at the crossing', () => {
  let world = callAt(withPhone(), { pin: PIN });
  world = run(stayAt(graph, world, 'amb', [0.001, 0.001]), 5);
  assert.equal(world.emergencies[0].status, 'TO_PATIENT', 'standing at the crossing');
  world = run(stayAt(graph, world, 'amb', PIN));
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
});

test('the button is judged by the distance to the pin', () => {
  const far = [0.001, 0.0065]; // 610 m from the crossing, 360 m from the pin
  const world = callAt(withPhone(), { pin: PIN });
  const there = stayAt(graph, world, 'amb', far);
  assert.doesNotThrow(() => finishStep(graph, there, { ambulanceId: 'amb', status: 'TO_PATIENT' }));
});

test('the simulator still drives to the crossing, and a restart keeps the place', () => {
  const world = callAt(city(), { pin: PIN, place: details });
  assert.equal(run(world, 60).emergencies[0].status, 'ON_SCENE');
  const copy = JSON.parse(JSON.stringify(takeSnapshot(world)));
  const [restored] = restoreWorld(graph, city(), copy, []).world.emergencies;
  assert.deepEqual([restored.pin, restored.place], [PIN, details]);
});
