// Shadow mode: GoldenHour watches and writes down what it would have done. People dispatch as usual.
// The trackers and patients are FAKE.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';
import WebSocket from 'ws';
import { traccarMessage } from '../scripts/fakeTracker.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { atRealTime, createWorld } from '../src/core/engine.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { findProblems } from '../src/monitor.js';
import { createRealClock } from '../src/sim/realClock.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { createTrackers } from '../src/sim/trackers.js';
import { createHub, NOT_LOGGED_IN } from '../src/ws/hub.js';
import { eventMessage, snapshotMessage, stateMessage } from '../src/ws/messages.js';
import { memoryNamed, memoryUsers, squareGraph } from './helpers.js';

const graph = squareGraph();
const SECRET = 'fake-secret-for-tests-'.padEnd(40, 'x');
const NOW = Date.parse('2026-12-31T04:30:00Z');
const SITE = 'http://site';
const tokens = createTokens('x'.repeat(40));
const [A, B, C, D] = [[0, 0], [0, 0.001], [0.001, 0.001], [0.001, 0]];
const hospitals = [
  { id: 'h1', name: 'Near Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 },
  { id: 'h2', name: 'Alternative Hospital', nodeId: 'a', specialties: ['general'], totalBeds: 5, freeBeds: 5 },
];
const vehicle = (n, homeNodeId) => ({ id: `a${n}`, code: `AMB-${n}`, homeNodeId, hospitalId: 'h1', duty: 'ON', mode: 'GPS', trackerId: `FAKE-${n}` });
let stops = [];
afterEach(() => { stops.forEach((stop) => stop()); stops = []; });

async function start(t, { shadow = true } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const fleet = [vehicle(1, 'a'), vehicle(2, 'b'), { ...vehicle(3, 'd'), mode: null, trackerId: undefined }];
  const ambulances = memoryNamed('code', fleet);
  let steady = 0;
  let hub;
  const missed = [];
  const audit = [];
  const events = [];
  const world = { ...atRealTime(createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals }), NOW / 1000).world, ...(shadow && { shadow: true }) };
  const runner = createSimRunner({
    graph, world, realOnly: true, clock: createRealClock({ wall: Date.now, steady: () => steady }), onError: assert.fail, onProblem: assert.fail,
    onState: (current) => hub?.broadcast(stateMessage(graph, current, runner.getSettings())),
    onEvents: (list) => list.forEach((event) => { events.push(event); hub?.broadcast(eventMessage(graph, event, runner.getWorld())); }),
  });
  const trackers = createTrackers({ graph, runner, ambulances });
  trackers.load(fleet);
  let lastId = 0;
  const passwordHash = await hashPassword('fake-password');
  const server = createServer(createApp({
    graph, runner, tokens, trackers, ambulances, trackerSecret: SECRET, realOnly: true, shadow, allowedOrigins: [SITE], pingDb: async () => {},
    users: memoryUsers([{ id: 'd1', username: 'crew', role: 'driver', ambulanceId: 'a1', passwordHash }]),
    audit: { record: (entry) => audit.push(entry), list: async () => audit },
    hospitals: memoryNamed('name', hospitals), missedCalls: { add: async (entry) => { missed.push(entry); } },
    emergencies: { newId: () => (++lastId).toString(16).padStart(24, '0'), findByRequestKey: async () => null, findById: async () => null },
  }));
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  hub = createHub({ server, shadow, allowedOrigins: [SITE], verifyToken: tokens.verify, getSnapshot: () => snapshotMessage(graph, runner.getWorld(), runner.getSettings()), getRaceMessages: () => [] });
  stops.push(() => { hub.close(); server.close(); server.closeAllConnections(); });
  const { port } = server.address();
  const as = (role, more) => tokens.sign({ id: role, username: role, role, ...more });
  const send = async (method, path, body, token = as('dispatcher')) => {
    const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const city = {
    runner, missed, audit, events, as, send, world: () => runner.getWorld(),
    ambulance: (id) => runner.getWorld().ambulances.find((item) => item.id === id),
    call: () => runner.getWorld().emergencies[0],
    pass(seconds) { t.mock.timers.tick(seconds * 1000); steady += seconds * 1000; runner.step(200); trackers.checkSilent(); },
    async place(n, position) { return (await send('POST', '/tracker/positions', traccarMessage({ trackerId: `FAKE-${n}`, position, at: Date.now() }), SECRET)).body.ignored; },
    async stay(n, position) { for (let i = 0; i < 4; i++) { city.pass(10); await city.place(n, position); } city.pass(1); },
    async newCall() { return (await send('POST', '/emergencies', { type: 'other', severity: 1, position: C, requestKey: 'k'.repeat(20) })).body; },
    assign: (change) => send('POST', `/emergencies/${city.call().id}/assign`, change),
    async listen(role) {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: SITE });
      const messages = [];
      socket.on('message', (data) => messages.push(JSON.parse(data)));
      const closed = new Promise((resolve) => { socket.on('close', resolve); });
      await new Promise((resolve) => { socket.on('open', resolve); });
      socket.send(JSON.stringify({ type: 'auth', payload: { token: as(role, { ambulanceId: 'a1' }) } }));
      return { messages, closed };
    },
  };
  await city.place(1, A);
  await city.place(2, B);
  return city;
}
const settle = () => new Promise((resolve) => { setTimeout(resolve, 60); });

test('nobody is sent, and the suggestion is written down but shown to nobody', async (t) => {
  const city = await start(t);
  const { messages } = await city.listen('dispatcher');
  const answer = await city.newCall();
  city.pass(5);
  city.pass(5);
  assert.deepEqual([city.call().status, city.call().ambulanceId, city.call().hospitalId], ['WAITING', null, null], 'the program decides nothing');
  assert.ok(city.world().ambulances.every(({ status, route }) => status === 'AVAILABLE' && !route));
  const { suggestion } = city.call();
  assert.deepEqual([suggestion.ambulance.code, suggestion.hospital.name], ['AMB-2', 'Near Hospital']);
  assert.ok(suggestion.ambulance.seconds > 5 && suggestion.hospital.seconds > 5);

  await settle();
  assert.ok(messages.some(({ type }) => type === 'emergency.updated'));
  const options = await city.send('GET', `/emergencies/${answer.id}/options`);
  const choices = await city.send('GET', `/emergencies/${answer.id}/hospitals`);
  for (const shown of [answer, messages, options.body, choices.body]) assert.doesNotMatch(JSON.stringify(shown), /suggest|recommended|"seconds":\d/);
  assert.deepEqual(options.body.map(({ code }) => code), ['AMB-1', 'AMB-2', 'AMB-3'], 'in order of their names, not of time');
  assert.deepEqual(choices.body.map(({ name }) => name), ['Alternative Hospital', 'Near Hospital']);
  assert.equal(messages.find(({ type }) => type === 'snapshot').payload.shadow, true);
});

test('the real decision is recorded, then the suggestion appears and a different choice asks for a reason', async (t) => {
  const city = await start(t);
  const { id } = await city.newCall();
  const { messages } = await city.listen('dispatcher');
  assert.equal((await city.assign({ from: null, to: 'a1' })).status, 204);
  await settle();
  const shown = messages.findLast(({ type }) => type === 'emergency.updated').payload;
  assert.equal(shown.suggestion.ambulance.code, 'AMB-2');
  assert.equal(shown.suggestion.hospital, undefined, 'no hospital was chosen yet');
  assert.deepEqual([shown.decision.ambulance.same, shown.decision.ambulance.by, shown.decision.ambulance.late], [false, 'dispatcher', false]);
  const reason = (body) => city.send('POST', `/emergencies/${id}/reason`, body);
  assert.equal((await reason({ part: 'ambulance', reason: 'because Mr X said so' })).status, 400, 'only from the list, so no patient gets into it');
  assert.equal((await reason({ part: 'hospital', reason: 'habit' })).status, 409);
  assert.equal((await reason({ part: 'ambulance', reason: 'crew_busy' })).status, 204);
  assert.equal(city.call().decision.ambulance.reason, 'crew_busy');

  assert.equal((await city.send('POST', `/emergencies/${id}/hospital`, { from: null, to: 'h1' })).status, 204);
  assert.equal(city.call().decision.hospital.same, true);
  assert.equal((await reason({ part: 'hospital', reason: 'habit' })).status, 409, 'nothing to explain');
  await city.assign({ from: 'a1', to: 'a2' });
  assert.deepEqual([city.call().ambulanceId, city.call().decision.ambulance.code], ['a2', 'AMB-1'], 'the first decision counts, it was made without the suggestion');
  assert.deepEqual(city.audit.filter(({ target }) => target === id).map(({ action }) => action), ['emergency.create', 'emergency.assign', 'emergency.reason', 'emergency.hospital', 'emergency.assign']);
});

test('the trip is measured with the tracker, and a silent one leaves a gap', async (t) => {
  const city = await start(t);
  const { id } = await city.newCall();
  await city.assign({ from: null, to: 'a1' });
  const [leg] = city.call().routes;
  assert.ok(leg.seconds > 15);
  city.pass(70); // silent
  city.pass(30);
  assert.equal(city.call().silences.length, 1);
  await city.stay(1, C);
  assert.equal(city.call().status, 'ON_SCENE');
  const [gap] = city.call().silences;
  assert.ok(gap.to - gap.from >= 10, 'the gap is closed when it is back');
  await city.send('POST', `/emergencies/${id}/hospital`, { from: null, to: 'h1' });
  await city.stay(1, D);
  await city.stay(1, D);
  assert.equal(city.call(), undefined, 'the trip has ended by itself');
  const saved = city.events.findLast(({ type }) => type === 'EMERGENCY_UPDATED').emergency;
  assert.equal(saved.status, 'COMPLETED');
  assert.ok(saved.suggestion && saved.decision.hospital, 'and is saved with both');
});

test('people can record what really happened, also with a vehicle that we cannot see or do not know', async (t) => {
  const city = await start(t);
  await city.newCall();
  assert.equal((await city.assign({ from: null, to: 'a3', late: true })).status, 204, 'it has no tracker');
  for (let i = 0; i < 20; i++) city.pass(10);
  assert.deepEqual([city.call().status, city.ambulance('a3').position, city.call().routes[0].seconds], ['TO_PATIENT', D, null], 'the simulator never drives a real one');
  assert.equal(city.call().decision.ambulance.late, true);
  assert.equal((await city.assign({ from: 'a3', to: 'outside' })).status, 204);
  assert.equal(city.call(), undefined);
  const saved = city.events.findLast(({ type }) => type === 'EMERGENCY_UPDATED').emergency;
  assert.deepEqual([saved.status, saved.closed.outcome], ['INTERRUPTED', 'other_vehicle']);
  assert.equal(city.ambulance('a3').emergencyId, null);
});

test('no driver message can leave, and nothing that would steer a crew or a hospital works', async (t) => {
  const city = await start(t);
  const driver = await city.listen('driver');
  assert.equal(await driver.closed, NOT_LOGGED_IN);
  const { id } = await city.newCall();
  await city.assign({ from: null, to: 'a1' });
  await settle();
  assert.deepEqual(driver.messages.map(({ type }) => type), ['auth.ended'], 'nothing about a call');
  const token = city.as('driver', { ambulanceId: 'a1' });
  for (const [method, path, body] of [['GET', '/driver/ambulance'], ['POST', '/driver/duty', { onDuty: true }], ['POST', '/driver/step', { status: 'TO_PATIENT' }]]) {
    assert.equal((await city.send(method, path, body, token)).body.error.code, 'SHADOW_MODE', path);
  }
  const login = await city.send('POST', '/auth/login', { username: 'crew', password: 'fake-password' }, null);
  assert.deepEqual([login.status, login.body.error.code], [403, 'SHADOW_MODE']);
  await city.send('POST', `/emergencies/${id}/hospital`, { from: null, to: 'h1' });
  const hospital = city.as('hospital', { hospitalId: 'h1' });
  const overview = await city.send('GET', '/hospital', undefined, hospital);
  assert.deepEqual([overview.body.incoming, overview.body.shadow], [[], true], 'the hospital hears of patients in its usual way');
  for (const [path, body, by] of [
    [`/hospital/patients/${id}/answer`, { accept: true }, hospital], [`/emergencies/${id}/route`, { via: 'ab' }], ['/ambulances/a2/reposition', { nodeId: 'c' }, city.as('admin')],
  ]) assert.equal((await city.send('POST', path, body, by)).body.error.code, 'SHADOW_MODE', path);
  assert.equal((await city.send('PATCH', '/simulation', { autoMove: true }, city.as('admin'))).body.error.code, 'SHADOW_MODE');
});

test('a call that GoldenHour missed is counted with a reason from a list', async (t) => {
  const city = await start(t);
  const add = (body, token) => city.send('POST', '/emergencies/missed', body, token);
  assert.equal((await add({ reason: 'too_busy', at: new Date(NOW - 3600_000).toISOString() })).status, 204);
  assert.equal((await add({ reason: 'Mrs Fake called' })).status, 400);
  for (const at of ['yesterday', new Date(NOW + 3600_000).toISOString(), new Date(NOW - 40 * 86_400_000).toISOString()]) assert.equal((await add({ reason: 'forgotten', at })).status, 400, at);
  assert.deepEqual(city.missed.map(({ reason, by, at }) => [reason, by, at.getTime()]), [['too_busy', 'dispatcher', NOW - 3600_000]]);
});

test('a restart goes on watching, and still sends nobody', async (t) => {
  const city = await start(t);
  await city.newCall();
  const before = city.world();
  const fresh = { ...before, emergencies: [], ambulances: before.ambulances.map((each) => ({ ...each, fresh: false })) };
  const { world } = restoreWorld(graph, fresh, takeSnapshot(before), [city.call()]);
  assert.equal(world.shadow, true);
  assert.equal(world.emergencies[0].suggestion.ambulance.code, 'AMB-2');
});

test('the alerts say what is missing, and not that a patient waits for our ambulance', async (t) => {
  const city = await start(t);
  await city.newCall();
  city.pass(400);
  const look = () => findProblems({ world: city.world(), realOnly: true, databaseOk: true, savingLate: false, errors: 0 });
  assert.match(look().get('waiting'), /not been recorded/);
});

test('without shadow mode real ambulances are sent as before, and its extra routes are closed', async (t) => {
  const city = await start(t, { shadow: false });
  await city.newCall();
  city.pass(1);
  assert.deepEqual([city.call().ambulanceId, city.call().suggestion], ['a2', undefined]);
  assert.equal((await city.send('POST', '/emergencies/missed', { reason: 'forgotten' })).status, 409);
  assert.equal((await city.assign({ from: 'a2', to: 'outside' })).status, 409);
});

test('real ambulances mean shadow mode, unless somebody turns it off on purpose', () => {
  const env = { MONGODB_URI: 'mongodb://x', JWT_SECRET: 's'.repeat(32) };
  assert.equal(readConfig(env).shadow, false, 'the simulation stays as it is');
  assert.equal(readConfig({ ...env, FLEET_MODE: 'real' }).shadow, true);
  assert.equal(readConfig({ ...env, FLEET_MODE: 'real', SHADOW_MODE: 'off' }).shadow, false);
  assert.throws(() => readConfig({ ...env, SHADOW_MODE: 'on' }), /SHADOW_MODE/);
  assert.throws(() => readConfig({ ...env, FLEET_MODE: 'real', SHADOW_MODE: 'maybe' }), /SHADOW_MODE/);
});
