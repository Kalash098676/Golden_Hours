import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { assessPatient, CRITICAL_REASONS } from '../src/core/condition.js';
import { createEmergency, createWorld, ON_SCENE_SECONDS, repositionAmbulance, startFoundPatient, tick } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const signed = { by: 'driver1', at: '2026-12-29T10:00:00.000Z' };
const setup = () => createWorld(graph, {
  ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }, { id: 'amb2', code: 'AMB-2', nodeId: 'c' }],
  hospitals: [{ id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 }],
});
const run = (world, seconds) => {
  for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world));
  return world;
};
/** amb1 has a serious patient at b, and amb2 stays free. */
const withJob = () => createEmergency(graph, setup(), { id: 'job1', type: 'other', severity: 2, nodeId: 'b' }).world;
const onScene = () => run(withJob(), 20);
const assess = (world, change) => assessPatient(world, { emergencyId: 'job1', ambulanceId: 'amb1', reason: null, ...signed, ...change });

test('the driver confirms the severity, and a second tap changes nothing', () => {
  const before = onScene();
  const first = assess(before, { severity: 2 });
  assert.deepEqual(first.world.emergencies[0].severityLog, [{ from: 2, to: 2, reason: null, ...signed, simTime: before.simTime }]);
  assert.deepEqual(first.events.map(({ type }) => type), ['EMERGENCY_UPDATED']);
  assert.equal(before.emergencies[0].severityLog.length, 0, 'the old world stays as it was');
  assert.deepEqual(assess(first.world, { severity: 2 }), { world: first.world, events: [] });
});

test('only raising to critical needs a reason, and only from the list', () => {
  const world = onScene();
  for (const reason of [null, 'because', 'toString']) assert.throws(() => assess(world, { severity: 1, reason }), /why/);
  for (const reason of CRITICAL_REASONS) assert.equal(assess(world, { severity: 1, reason }).world.emergencies[0].severity, 1);
  assert.throws(() => assess(world, { severity: 3, reason: 'bleeding' }), /Only a change to critical/);
  const critical = assess(world, { severity: 1, reason: 'bleeding' }).world;
  const lowered = assess(critical, { severity: 3 }).world.emergencies[0];
  assert.deepEqual(lowered.severityLog.map(({ from, to, reason }) => [from, to, reason]), [[2, 1, 'bleeding'], [1, 3, null]]);
});

test('the condition can be set only with the patient, and only for the own job', () => {
  assert.throws(() => assess(run(withJob(), 1), { severity: 3 }), /after you have reached/);
  const world = onScene();
  for (const wrong of [{ ambulanceId: 'amb2' }, { ambulanceId: null }, { emergencyId: 'other' }]) {
    assert.throws(() => assess(world, { severity: 3, ...wrong }), /not your current job/);
  }
  const waiting = createEmergency(graph, world, { id: 'job2', type: 'other', severity: 2, nodeId: 'b' }).world;
  assert.throws(() => assess(waiting, { emergencyId: 'job2', ambulanceId: null, severity: 3 }), /not your current job/);
  const driving = run(world, ON_SCENE_SECONDS);
  assert.equal(driving.emergencies[0].status, 'TO_HOSPITAL');
  assert.equal(assess(driving, { severity: 3 }).world.emergencies[0].severity, 3);
  assert.throws(() => assess(run(driving, 60), { severity: 3 }), /not your current job/, 'the trip is over');
});

test('the severity log cannot grow without end', () => {
  let world = onScene();
  for (let i = 0; i < 20; i++) ({ world } = assess(world, { severity: i % 2 ? 2 : 3 }));
  assert.throws(() => assess(world, { severity: 3 }), /too often/);
});

const find = (world, change) => startFoundPatient(graph, world, {
  id: 'found', ambulanceId: 'amb1', type: 'other', severity: 2, reason: null, ...signed, ...change,
});

test('a driver without a job can start a trip for a patient found on the way', () => {
  const started = find(setup());
  assert.deepEqual(started.events.map(({ type }) => type), ['EMERGENCY_UPDATED', 'ROUTE_UPDATED']);
  const [emergency] = started.world.emergencies;
  assert.ok(emergency.foundByDriver);
  assert.deepEqual(emergency.severityLog, [{ from: null, to: 2, reason: null, ...signed, simTime: 0 }]);
  const [ambulance, other] = run(started.world, 1).ambulances;
  assert.deepEqual([ambulance.status, ambulance.emergencyId, other.status], ['ON_SCENE', 'found', 'AVAILABLE']);
  const end = run(started.world, ON_SCENE_SECONDS + 60);
  assert.equal(end.emergencies.length, 0);
  assert.deepEqual([end.ambulances[0].status, end.ambulances[0].nodeId], ['AVAILABLE', 'd']);
});

test('a moving ambulance stops at the next crossing for the patient', () => {
  const moving = run(repositionAmbulance(graph, setup(), 'amb1', 'd').world, 3); // between a and b
  const { world } = find(moving);
  assert.equal(world.emergencies[0].nodeId, 'b');
  assert.deepEqual(world.ambulances[0].position, moving.ambulances[0].position, 'it does not jump');
  assert.equal(run(world, 10).ambulances[0].status, 'ON_SCENE');
});

test('a found patient needs a free ambulance, and a reason if critical', () => {
  assert.throws(() => find(run(withJob(), 1)), /already have a job/);
  assert.throws(() => find(setup(), { ambulanceId: 'gone' }), /out of service/);
  assert.throws(() => find(setup(), { severity: 1 }), /why/);
  assert.equal(find(setup(), { severity: 1, reason: 'unconscious' }).world.emergencies[0].severity, 1);
});

test('the server takes the ambulance and user from the login, not from the request', async (t) => {
  const saved = [];
  const runner = createSimRunner({
    graph, world: onScene(), onState() {}, onEvents: (events) => saved.push(...events), onError: assert.fail,
  });
  const tokens = createTokens('x'.repeat(40));
  const app = createApp({ graph, runner, tokens, allowedOrigins: [], emergencies: { newId: () => 'new1' } });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (path, body, { role = 'driver', ambulanceId = 'amb1' } = {}) => (await fetch(
    `http://127.0.0.1:${server.address().port}/api/driver/${path}`,
    {
      method: 'POST', body: JSON.stringify(body),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokens.sign({ id: 'u', username: `of-${ambulanceId}`, role, ambulanceId })}`,
      },
    },
  )).status;
  const raise = { emergencyId: 'job1', severity: 1, reason: 'breathing' };

  assert.equal(await send('condition', raise, { ambulanceId: 'amb2' }), 409);
  assert.equal(await send('condition', raise, { role: 'dispatcher' }), 403);
  for (const wrong of [
    { ...raise, severity: 4 }, { ...raise, severity: '1' }, { ...raise, reason: 'free text' }, { ...raise, emergencyId: { $ne: null } },
    { ...raise, ambulanceId: 'amb1' }, { ...raise, by: 'someone' }, { ...raise, patientName: 'A name' },
  ]) assert.equal(await send('condition', wrong), 400, JSON.stringify(wrong));
  assert.equal(runner.getWorld().emergencies[0].severity, 2, 'nothing has changed so far');

  assert.equal(await send('condition', raise), 204);
  const [{ severity, severityLog }] = runner.getWorld().emergencies;
  assert.equal(severity, 1);
  assert.equal(severityLog[0].by, 'of-amb1');
  assert.ok(Math.abs(Date.now() - Date.parse(severityLog[0].at)) < 5000);
  assert.equal(saved.at(-1).emergency.severityLog.length, 1, 'the recorder gets the log');

  assert.equal(await send('found-patient', { type: 'other', severity: 3 }), 409); // amb1 is busy
  assert.equal(await send('found-patient', { type: 'other', severity: 3, name: 'A name' }, { ambulanceId: 'amb2' }), 400);
  assert.equal(await send('found-patient', { type: 'other', severity: 3 }, { ambulanceId: 'amb2' }), 204);
  assert.equal(runner.getWorld().ambulances[1].emergencyId, 'new1');
});
