// A request that is sent twice must not send two ambulances.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { atRealTime, createEmergency, createWorld } from '../src/core/engine.js';
import { restoreWorld, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general', 'cardiac'], totalBeds: 5, freeBeds: 5 };
const city = () => createWorld(graph, { ambulances: ['a1', 'a2', 'a3'].map((id) => ({ id, code: id, nodeId: 'a' })), hospitals: [hospital] });
const KEY = 'page-1234567890-abcdef';

async function serve(t, { world = city(), stored = [], waitUntilSaved, realOnly } = {}) {
  let ids = 0;
  const saved = new Map(stored.map((call) => [call.requestKey, call]));
  const runner = createSimRunner({
    graph, world, onState() {}, onError: assert.fail,
    onEvents: (events) => events.forEach(({ emergency }) => { if (emergency) saved.set(emergency.requestKey, emergency); }),
  });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, realOnly, allowedOrigins: [], pingDb: async () => {}, waitUntilSaved,
    emergencies: { newId: () => String(++ids).padStart(24, '0'), findByRequestKey: async (key) => saved.get(key) ?? null },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const post = async (body, username = 'staff') => {
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/emergencies`, {
      method: 'POST', body: JSON.stringify({ position: [0.001, 0.001], type: 'other', severity: 1, ...body }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: username, username, role: 'dispatcher' })}` },
    });
    return { status: answer.status, body: await answer.json() };
  };
  return { post, runner, saved, calls: () => runner.getWorld().emergencies.length };
}

test('the same request twice is one call, also when both arrive at once', async (t) => {
  const { post, calls } = await serve(t);
  const answers = await Promise.all([post({ requestKey: KEY }), post({ requestKey: KEY })]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 201]);
  assert.equal(answers[0].body.id, answers[1].body.id);
  assert.equal((await post({ requestKey: KEY })).body.id, answers[0].body.id);
  assert.equal(calls(), 1);
});

test('after a restart the same request still finds its call, also a closed one', async (t) => {
  const first = createEmergency(graph, city(), { id: 'f'.repeat(24), type: 'other', severity: 1, nodeId: 'c', requestKey: KEY }).world;
  const { world } = restoreWorld(graph, city(), JSON.parse(JSON.stringify(takeSnapshot(first))), []);
  const open = await serve(t, { world });
  assert.deepEqual([(await open.post({ requestKey: KEY })).status, open.calls()], [200, 1]);
  const closed = await serve(t, { stored: [{ ...first.emergencies[0], status: 'COMPLETED' }] });
  const { status, body } = await closed.post({ requestKey: KEY });
  assert.deepEqual([status, body.status, closed.calls()], [200, 'COMPLETED', 0]);
});

test('the same key for another call is refused, not mixed up', async (t) => {
  const { post, calls } = await serve(t);
  await post({ requestKey: KEY });
  for (const other of [{ severity: 3 }, { type: 'cardiac' }, { position: [0, 0] }]) assert.equal((await post({ requestKey: KEY, ...other })).status, 409);
  assert.equal((await post({ requestKey: KEY }, 'someone-else')).status, 409);
  assert.equal(calls(), 1);
});

test('a recent call nearby gives a warning, and a person decides', async (t) => {
  const { post, calls, runner } = await serve(t);
  const first = await post({ requestKey: `${KEY}1` });
  const second = await post({ requestKey: `${KEY}2`, position: [0.001, 0.0015] });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'NEARBY_CALL');
  assert.deepEqual(second.body.error.nearby.map(({ id, type, meters }) => [id, type, meters]), [[first.body.id, 'other', 56]]);
  assert.equal(calls(), 1, 'nothing was created, and nothing was merged');
  assert.equal((await post({ requestKey: `${KEY}2`, position: [0.001, 0.0015], evenIfNearby: true })).status, 201);
  assert.equal(calls(), 2);
  assert.equal((await post({ requestKey: `${KEY}3`, position: [0, 0] })).status, 201, 'another place');
  runner.change((world) => ({ world: { ...world, simTime: world.simTime, emergencies: world.emergencies.map((call) => ({ ...call, times: { ...call.times, created: call.times.created - 1801 } })) }, events: [] }));
  assert.equal((await post({ requestKey: `${KEY}4` })).status, 201, 'half an hour ago is another patient');
});

test('with real ambulances the key is needed, and it stays out of what drivers get', async (t) => {
  const { post } = await serve(t, { world: atRealTime(city(), 1_800_000_000).world, realOnly: true });
  assert.equal((await post({})).status, 400);
  for (const wrong of ['short', 5, 'x'.repeat(101), 'has spaces in the middle of it']) assert.equal((await post({ requestKey: wrong })).status, 400);
  assert.equal((await post({ requestKey: KEY })).status, 201);
  const message = { type: 'emergency.updated', payload: { id: 'x', ambulanceId: 'a1', requestKey: KEY, createdBy: 'staff' } };
  assert.deepEqual(visibleTo({ role: 'driver', ambulanceId: 'a1' }, message).payload, { id: 'x', ambulanceId: 'a1' });
});

test('a database that does not answer does not hold up help', async (t) => {
  t.mock.method(console, 'error', () => {});
  const runner = createSimRunner({ graph, world: city(), onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({ graph, runner, tokens, allowedOrigins: [], pingDb: async () => {}, emergencies: { newId: () => 'a'.repeat(24), findByRequestKey: () => new Promise(() => {}) } }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const start = performance.now();
  const { status } = await fetch(`http://127.0.0.1:${server.address().port}/api/emergencies`, {
    method: 'POST', body: JSON.stringify({ position: [0.001, 0.001], type: 'other', severity: 1, requestKey: KEY }),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', role: 'dispatcher' })}` },
  });
  assert.equal(status, 201);
  assert.ok(performance.now() - start < 4000);
});

test('without a key the simulation works as before, with no warning', async (t) => {
  const { post, calls } = await serve(t);
  for (let i = 0; i < 2; i++) assert.equal((await post({})).status, 201);
  assert.equal(calls(), 2);
});
