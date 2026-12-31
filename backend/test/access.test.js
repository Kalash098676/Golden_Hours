// Starts the real HTTP and WebSocket servers with fake storage, and checks
// what each role can do.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import { hashPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createPhones } from '../src/sim/phones.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { createHub, NOT_LOGGED_IN } from '../src/ws/hub.js';
import { visibleTo } from '../src/ws/visibility.js';
import { eventMessage, snapshotMessage, stateMessage } from '../src/ws/messages.js';
import { squareGraph } from './helpers.js';

const ORIGIN = 'http://localhost:5173';
const graph = squareGraph();
const tokens = createTokens('x'.repeat(40));
const ID = 'a'.repeat(24);
const everyHour = Array(24).fill(0.1);
const demand = { zoneMeters: 300, zones: [{ id: '0-0', position: [0, 0], nodeIds: [...graph.nodes.keys()], weekday: everyHour, weekend: everyHour }] };
let server;
let hub;
let runner;
let base;

before(async () => {
  const world = createWorld(graph, {
    ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }, { id: 'amb2', code: 'AMB-2', nodeId: 'c' }],
    hospitals: [{ id: 'h1', name: 'Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 9, freeBeds: 9 }],
  });
  runner = createSimRunner({
    graph, world,
    onState: (current) => hub.broadcast(stateMessage(graph, current, runner.getSettings())),
    onEvents: (events) => events.forEach((event) => hub.broadcast(eventMessage(graph, event))),
    onError: assert.fail,
  });
  const passwordHash = await hashPassword('right-password');
  const empty = async () => [];
  const app = createApp({
    graph, runner, tokens, demand,
    phones: createPhones({ onChange: (phones) => hub.broadcast({ type: 'phones.updated', payload: { phones } }) }),
    raceRunner: { canStart: () => false, get: () => undefined },
    allowedOrigins: [ORIGIN],
    recordCongestion: () => {},
    pingDb: async () => {},
    users: { findByUsername: async (username) => (username === 'sam' ? { id: 'u', username, role: 'dispatcher', passwordHash } : null), listAll: empty, insert: async (user) => user, updateStaff: async () => null },
    registrations: { listPending: empty, move: async () => null, findByCodeHash: async () => null },
    ambulances: { listActive: empty, create: async () => null, update: async () => ({}) },
    hospitals: { listActive: empty, create: async () => null, update: async () => ({}) },
    signals: { list: empty, setTimings: async () => null },
    decisions: { listRecent: empty },
    emergencies: { newId: () => ID, listRecent: empty, findById: async () => null, erasePatient: async () => false },
    races: { listRecent: empty, findById: async () => null },
    analytics: { listTrips: empty, tripSummary: async () => ({}), emergencyCounts: async () => ({}), raceSummary: async () => ({}), latestModel: async () => ({}) },
  });
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  hub = createHub({
    server, allowedOrigins: [ORIGIN], verifyToken: tokens.verify, authTimeoutMs: 1000,
    getSnapshot: () => snapshotMessage(graph, runner.getWorld(), runner.getSettings()),
    getRaceMessages: () => [{ type: 'race.state', payload: {} }],
  });
  base = `127.0.0.1:${server.address().port}`;
});

after(() => {
  hub.close();
  server.close();
  server.closeAllConnections();
});

const tokenFor = (role, ambulanceId) => tokens.sign({ id: role, username: role, role, ambulanceId });
const request = (method, path, token, body) => fetch(`http://${base}/api${path}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  body: body && JSON.stringify(body),
});

const STAFF = ['admin', 'dispatcher'];
const ROUTES = [
  ['GET', '/auth/me', ['admin', 'dispatcher', 'driver', 'hospital']],
  ['GET', '/network', ['admin', 'dispatcher', 'driver', 'hospital']],
  ['GET', '/ambulances', STAFF], ['POST', '/ambulances', ['admin']],
  ['PATCH', `/ambulances/${ID}`, ['admin']], ['DELETE', `/ambulances/${ID}`, ['admin']],
  ['POST', `/ambulances/${ID}/reposition`, STAFF], ['POST', `/ambulances/${ID}/tracker`, ['admin']], ['POST', `/ambulances/${ID}/duty`, STAFF], ['GET', '/trackers', ['admin']],
  ['GET', '/coverage', STAFF], ['GET', '/coverage/expected', STAFF],
  ['GET', '/hospitals', STAFF], ['POST', '/hospitals', ['admin']],
  ['PATCH', `/hospitals/${ID}`, ['admin']], ['DELETE', `/hospitals/${ID}`, ['admin']], ['POST', `/hospitals/${ID}/password`, ['admin']],
  ['GET', '/registrations', ['admin']], ['POST', `/registrations/${ID}/approve`, ['admin']],
  ['POST', `/registrations/${ID}/reject`, ['admin']],
  ['GET', '/signals', STAFF], ['PATCH', '/signals/J1', ['admin']], ['GET', '/signal-decisions', STAFF], ['GET', '/signal-priority', STAFF], ['POST', '/signal-priority', STAFF], ['POST', '/signal-priority/1-1/cancel', STAFF], ['POST', `/emergencies/${ID}/place`, STAFF],
  ['GET', '/emergencies', STAFF], ['POST', '/emergencies', STAFF], ['GET', `/emergencies/${ID}`, STAFF],
  ['GET', `/emergencies/${ID}/options`, STAFF], ['POST', `/emergencies/${ID}/assign`, STAFF], ['POST', `/emergencies/${ID}/cancel`, STAFF],
  ['GET', `/emergencies/${ID}/routes`, STAFF], ['POST', `/emergencies/${ID}/route`, STAFF], ['POST', '/driver/step', ['driver']],
  ['POST', '/routes/compare', STAFF], ['PATCH', '/simulation', ['admin']],
  ['GET', '/traffic/levels', STAFF], ['GET', '/traffic/congestion', STAFF],
  ['POST', '/traffic/congestion', ['admin']], ['DELETE', '/traffic/congestion/x', ['admin']],
  ['GET', '/races', STAFF], ['POST', '/races', STAFF], ['GET', '/races/x', STAFF],
  ['GET', '/phones', STAFF], ['POST', '/phones', STAFF], ['DELETE', '/phones', STAFF],
  ['GET', '/driver/contact', ['driver']], ['POST', '/driver/push', ['driver']], ['POST', '/driver/push/stop', ['driver']], ['POST', `/ambulances/${ID}/phone`, ['admin']], ['POST', `/ambulances/${ID}/level`, ['admin']],
  ['POST', '/driver/answer', ['driver']], ['POST', `/emergencies/${ID}/accepted`, STAFF],
  ['POST', '/driver/condition', ['driver']], ['POST', '/driver/found-patient', ['driver']],
  ['GET', '/driver/ambulance', ['driver']], ['POST', '/driver/confirm', ['driver']], ['POST', '/driver/location', ['driver']],
  ['POST', '/driver/location/stop', ['driver']], ['POST', '/driver/duty', ['driver']],
  ['GET', '/hospital', ['hospital']], ['GET', '/hospital/account', ['hospital']], ['POST', '/hospital/plan', ['hospital']], ['POST', '/hospital/beds', ['hospital']], ['POST', `/hospital/patients/${ID}/answer`, ['hospital']],
  ['GET', `/emergencies/${ID}/hospitals`, STAFF], ['GET', `/emergencies/${ID}/patient`, STAFF], ['DELETE', `/emergencies/${ID}/patient`, ['admin']], ['POST', `/emergencies/${ID}/hospital`, STAFF],
  ['POST', '/hospital/ambulances', ['hospital']], ['POST', '/hospital/drivers', ['hospital']],
  ['PATCH', `/hospital/drivers/${ID}`, ['hospital']], ['POST', `/hospital/drivers/${ID}/password`, ['hospital']],
  ['POST', '/emergencies/missed', STAFF], ['POST', `/emergencies/${ID}/reason`, STAFF],
  ['GET', '/audit', ['admin']], ['GET', '/overview', ['admin']],
  ['GET', '/users', ['admin']], ['POST', '/users', ['admin']], ['PATCH', `/users/${ID}`, ['admin']], ['POST', `/users/${ID}/password`, ['admin']], ['DELETE', `/users/${ID}/two-factor`, ['admin']],
  ['GET', '/analytics/summary', STAFF], ['GET', '/analytics/model', STAFF], ['GET', '/analytics/report', STAFF], ['GET', '/analytics/trips', STAFF], ['GET', '/analytics/shadow', STAFF],
];

test('every route checks the role, and nothing works without a login', async () => {
  for (const [method, path, allowed] of ROUTES) {
    const body = method === 'GET' || method === 'DELETE' ? undefined : {};
    assert.equal((await request(method, path, null, body)).status, 401, `${method} ${path} without login`);
    for (const role of ['admin', 'dispatcher', 'driver', 'hospital']) {
      const { status } = await request(method, path, tokenFor(role, 'none'), body);
      const message = `${method} ${path} as ${role} gave ${status}`;
      if (allowed.includes(role)) assert.ok(status !== 401 && status !== 403 && status !== 500, message);
      else assert.equal(status, 403, message);
    }
  }
});

test('login works, and failures do not say what was wrong', async () => {
  const login = (username, password) => request('POST', '/auth/login', null, { username, password });
  const good = await login(' SAM ', 'right-password');
  const { token, user } = await good.json();
  assert.deepEqual(user, { username: 'sam', role: 'dispatcher', ambulanceId: null });
  assert.equal((await request('GET', '/emergencies', token)).status, 200);
  const [wrongPassword, wrongUser] = await Promise.all([login('sam', 'nope'), login('nobody', 'nope')]);
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(await wrongPassword.json(), await wrongUser.json());
  assert.equal((await login({ $ne: null }, { $ne: null })).status, 400);
});

test('repeated wrong passwords are blocked', async () => {
  const statuses = [];
  for (let i = 0; i < 11; i++) {
    statuses.push((await request('POST', '/auth/login', null, { username: 'target', password: 'guess' })).status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(401), 429]);
});

/** Connects and collects messages. first: what to send after opening. */
function connect(first, origin = ORIGIN) {
  const socket = new WebSocket(`ws://${base}/ws`, { origin });
  const messages = [];
  socket.on('message', (data) => messages.push(JSON.parse(data)));
  if (first) socket.on('open', () => socket.send(typeof first === 'string' ? first : JSON.stringify(first)));
  const closed = new Promise((resolve) => socket.on('close', resolve));
  socket.on('error', () => {});
  return { socket, messages, closed };
}
const auth = (token) => ({ type: 'auth', payload: { token } });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('sockets are closed without a valid login', async () => {
  const attempts = [
    connect(null), connect('not json'), connect(auth('fake')), connect({ type: 'race.subscribe', payload: { raceId: 'x' } }),
  ];
  for (const { closed, messages } of attempts) {
    assert.equal(await closed, NOT_LOGGED_IN);
    assert.ok(messages.every(({ type }) => type === 'auth.ended'), 'nothing else is sent');
  }
  assert.deepEqual(attempts.map(({ messages }) => messages.length), [0, 1, 1, 1]);
  assert.equal(await connect(auth(tokenFor('admin')), 'http://evil.example').closed, 1006); // wrong website
});

const types = (client) => new Set(client.messages.map((message) => message.type));
/** A busy computer may need longer than usual, so this waits for the event itself. */
async function until(isDone) {
  for (let i = 0; i < 200 && !isDone(); i++) await pause(20);
  assert.ok(isDone(), 'it did not happen within 4 seconds');
}

test('a driver receives only their own ambulance, route and job', async () => {
  const staff = connect(auth(tokenFor('dispatcher')));
  const driver = connect(auth(tokenFor('driver', 'amb1')));
  const other = connect(auth(tokenFor('driver', 'amb2')));
  const hospital = connect(auth(tokens.sign({ id: 'h', username: 'h', role: 'hospital', hospitalId: 'h1' })));
  await until(() => [staff, driver, other].every((client) => types(client).has('snapshot')) && types(hospital).has('auth.ok'));
  runner.createEmergency({ id: 'job1', type: 'other', severity: 1, nodeId: 'a' }); // amb1 is already there
  for (let i = 0; i < 8; i++) runner.step(100);
  for (const { socket } of [driver, hospital]) socket.send(JSON.stringify({ type: 'race.subscribe', payload: { raceId: 'x' } }));
  await until(() => types(staff).has('hospital.updated') && types(driver).has('error') && types(hospital).has('error'));
  await pause(80); // time for anything that should not arrive

  assert.ok(types(staff).has('hospital.updated'));
  assert.deepEqual(types(driver), new Set(['auth.ok', 'snapshot', 'emergency.updated', 'route.updated', 'state', 'error']));
  assert.ok(!types(other).has('emergency.updated'));
  assert.deepEqual(types(hospital), new Set(['auth.ok', 'error']), 'a hospital gets nothing over the socket');

  const driverText = JSON.stringify(driver.messages);
  assert.ok(driverText.includes('job1') && driverText.includes('amb1'));
  assert.ok(!driverText.includes('amb2') && !driverText.includes('AMB-2'));
  assert.ok(!JSON.stringify(other.messages).includes('job1'));

  for (const { socket } of [staff, driver, other, hospital]) socket.close();
});

test('ending a session closes the open connection of that user only', async () => {
  const [driver, other] = [connect(auth(tokenFor('driver', 'amb1'))), connect(auth(tokenFor('dispatcher')))];
  await until(() => [driver, other].every((client) => types(client).has('snapshot')));
  hub.endSession('driver');
  assert.equal(await driver.closed, NOT_LOGGED_IN);
  assert.equal(driver.messages.at(-1).type, 'auth.ended', 'hosts can lose the close code, so a message says it too');
  assert.equal(other.socket.readyState, WebSocket.OPEN);
  other.socket.close();
});

test('a phone needs only its link, and drivers never see it', async () => {
  const staff = connect(auth(tokenFor('dispatcher')));
  const driver = connect(auth(tokenFor('driver', 'amb1')));
  await until(() => [staff, driver].every((client) => types(client).has('snapshot')));
  const { code } = await (await request('POST', '/phones', tokenFor('dispatcher'))).json();
  const send = (body) => request('POST', '/phone/position', null, body).then(({ status }) => status);
  assert.equal(await send({ code, position: [0.0005, 0.0005] }), 204);
  assert.equal(await send({ code: 'guess', position: [0, 0] }), 410);
  assert.equal(await send({ code, position: [50, 50] }), 400); // not on this map
  assert.equal(await send({ code, position: ['0', 0] }), 400);
  assert.equal(await send({ code, position: [0, 0], name: 'x' }), 400);
  await pause(50);
  const seen = staff.messages.filter(({ type }) => type === 'phones.updated');
  assert.deepEqual(seen.at(-1).payload.phones.map(({ position }) => position), [[0.0005, 0.0005]]);
  assert.ok(!JSON.stringify(seen).includes(code), 'the secret code is not shown');
  assert.ok(driver.messages.every(({ type }) => type !== 'phones.updated'));

  assert.equal((await request('POST', '/phone/pause', null, { code })).status, 204);
  assert.deepEqual(await (await request('GET', '/phones', tokenFor('admin'))).json(), []);
  assert.equal((await request('DELETE', '/phones', tokenFor('admin'))).status, 204);
  assert.equal(await send({ code, position: [0, 0] }), 410);
  for (const { socket } of [staff, driver]) socket.close();
});

test('only the allowed website may call the API from another address', async () => {
  const ask = (origin) => fetch(`http://${base}/api/ambulances`, {
    method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' },
  });
  const allowed = await ask(ORIGIN);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(allowed.headers.get('access-control-allow-headers'), /Authorization/);
  assert.equal((await ask('https://evil.example')).headers.get('access-control-allow-origin'), null);
});

test('a driver is warned only about a jam that is still ahead', () => {
  const world = createWorld(graph, { ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }] });
  world.ambulances[0].route = { edgeIds: ['ab', 'bc'], edgeIndex: 1, offset: 0 };
  const warning = (edgeIds) => stateMessage(graph, { ...world, congestion: [{ edgeIds, multiplier: 2 }] }, {}).payload.ambulances[0].jamAhead;
  assert.deepEqual([['bc'], ['ab'], ['cd']].map(warning), [true, false, false]);
});

test('a driver does not learn who had the job before, or who decided', () => {
  const job = { id: 'job1', ambulanceId: 'amb2', status: 'CANCELLED', reassigned: [{ from: 'amb1', to: 'amb2', by: 'sam' }], cancelled: { reason: 'duplicate', by: 'sam' } };
  const user = { role: 'driver', ambulanceId: 'amb2' };
  const expected = { id: 'job1', ambulanceId: 'amb2', status: 'CANCELLED' };
  assert.deepEqual(visibleTo(user, { type: 'emergency.updated', payload: job }).payload, expected);
  assert.deepEqual(visibleTo(user, { type: 'snapshot', payload: { ambulances: [], emergencies: [job] } }).payload.emergencies, [expected]);
  assert.equal(visibleTo({ ...user, ambulanceId: 'amb1' }, { type: 'emergency.updated', payload: job }), null);
});
