// The database is down: help goes on, everybody is told, and nothing is lost once it is back.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createMonitor, findProblems } from '../src/monitor.js';
import { createRecorder } from '../src/sim/recorder.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const until = async (isTrue) => { for (let i = 0; i < 200 && !isTrue(); i++) await new Promise((resolve) => setTimeout(resolve, 10)); assert.ok(isTrue()); };

test('a call during an outage is taken, marked as not saved, and saved later with everything that happened', async (t) => {
  let isDown = true;
  const stored = new Map();
  const recorder = createRecorder({ save: async (item) => { if (isDown) throw new Error('down'); stored.set(item.id, structuredClone(item)); }, retryMs: 10, onError() {} });
  t.after(() => recorder.stop(100));
  const runner = createSimRunner({
    graph, world: createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a' }], hospitals: [{ id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 }] }),
    onState() {}, onError: assert.fail, onEvents: (events) => events.forEach(({ type, emergency }) => type === 'EMERGENCY_UPDATED' && recorder.record(emergency)),
  });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => { if (isDown) throw new Error('down'); }, isSavingLate: () => recorder.isLate(20),
    waitUntilSaved: (id) => recorder.waitUntilSaved(id, 30),
    emergencies: { newId: () => 'a'.repeat(24), findByRequestKey: async () => { throw new Error('down'); } },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  t.mock.method(console, 'error', () => {});
  const send = (method, path, body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', role: 'dispatcher' })}` },
  });
  const answer = await send('POST', '/emergencies', { type: 'other', severity: 1, position: [0.001, 0.001], requestKey: 'k'.repeat(20) });
  assert.deepEqual([answer.status, (await answer.json()).saved], [201, false]);
  await new Promise((resolve) => setTimeout(resolve, 30));
  const health = await send('GET', '/health');
  assert.deepEqual([health.status, await health.json()], [503, { server: 'ok', database: 'unavailable', calls: 'not saved' }]);
  runner.step(100);
  assert.equal(runner.getWorld().emergencies[0].ambulanceId, 'a1', 'the ambulance goes');
  assert.equal(stored.size, 0);
  isDown = false;
  await until(() => stored.size === 1 && !recorder.isLate(0));
  assert.equal(stored.get('a'.repeat(24)).ambulanceId, 'a1');
});

const world = { simTime: 0, emergencies: [], ambulances: [] };
test('with real ambulances the alert says what to do now', () => {
  const textOf = (realOnly) => findProblems({ world, realOnly, databaseOk: false, savingLate: true, errors: 0 }).get('saving');
  assert.match(textOf(true), /paper/);
  assert.doesNotMatch(textOf(false), /paper/);
});

test('a problem that stays is told again, so one missed message is not the end', async () => {
  let [now, problems] = [0, new Map([['database', 'Down.']])];
  const sent = [];
  const monitor = createMonitor({ look: async () => problems, send: async (text) => { sent.push(text); }, remindMs: 600_000, now: () => now });
  for (const at of [0, 30_000, 60_000, 600_000, 630_000, 660_000, 1_240_000]) { now = at; await monitor.check(); }
  assert.deepEqual(sent, ['Problem: Down.', 'Still a problem: Down.', 'Still a problem: Down.']);
  problems = new Map();
  await monitor.check();
  assert.equal(sent.at(-1), 'Solved: Down.');
});
