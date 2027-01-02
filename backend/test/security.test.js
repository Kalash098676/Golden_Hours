// The protections around the API: headers, limits, and the audit log.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import WebSocket from 'ws';
import { hashPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { ACTIONS, actionOf } from '../src/http/auditActions.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { createHub, TOO_MANY } from '../src/ws/hub.js';
import { memoryNamed, memoryUsers, squareGraph } from './helpers.js';

const graph = squareGraph();
const tokens = createTokens('x'.repeat(40));
const tokenFor = (role) => tokens.sign({ id: role, username: role, role });
const hospital = { id: 'h', name: 'Old Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 };
const PASSWORD = 'right-password';
let passwordHash, server, entries;
const servers = [];

before(async () => { passwordHash = await hashPassword(PASSWORD); });

async function start(options = {}) {
  entries = [];
  const runner = createSimRunner({
    graph, onState() {}, onEvents() {}, onError: assert.fail,
    world: createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] }),
  });
  server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {},
    ambulances: memoryNamed('code', [{ id: 'a1', code: 'AMB-1', homeNodeId: 'a' }]),
    hospitals: memoryNamed('name', [hospital]),
    users: memoryUsers([
      { id: 'u1', username: 'sam', role: 'dispatcher', passwordHash },
      { id: 'u2', username: 'driver', role: 'driver', ambulanceId: 'a1', passwordHash },
      { id: 'u3', username: 'care', role: 'hospital', hospitalId: 'h', passwordHash },
    ]),
    audit: { record: (entry) => entries.push(entry), list: async (query) => [query] },
    ...options,
  }));
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}
beforeEach(() => start());
after(() => servers.forEach((each) => { each.close(); each.closeAllConnections(); }));

const send = (method, path, { token, body, headers } = {}) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...headers },
  body: body && JSON.stringify(body),
});

test('every answer has the security headers, errors too', async () => {
  for (const path of ['/health', '/nothing-here']) {
    const { headers } = await send('GET', path);
    assert.match(headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('strict-transport-security'), null, 'only with https');
  }
  await start({ behindProxy: true });
  assert.match((await send('GET', '/health')).headers.get('strict-transport-security'), /max-age=31536000/);
});

test('too many requests of one visitor are stopped, others go on', async () => {
  await start({ behindProxy: true, requestLimit: { max: 5 } });
  const ask = (address) => send('GET', '/health', { headers: { 'X-Forwarded-For': address } });
  for (let i = 0; i < 5; i++) assert.equal((await ask('203.0.113.5')).status, 200);
  const stopped = await ask('203.0.113.5');
  assert.equal(stopped.status, 429);
  assert.ok(Number(stopped.headers.get('retry-after')) >= 1);
  assert.equal((await ask('203.0.113.6')).status, 200);
});

test('many phones behind one address do not lock each other out', async () => {
  await start({ behindProxy: true, requestLimit: { max: 5 } });
  const ask = (id, token = tokens.sign({ id, username: id, role: 'dispatcher' })) => send('GET', '/simulation', { token, headers: { 'X-Forwarded-For': '203.0.113.5' } });
  for (let phone = 0; phone < 4; phone++) {
    for (let i = 0; i < 5; i++) assert.notEqual((await ask(`phone${phone}`)).status, 429);
  }
  assert.equal((await ask('phone0')).status, 429, 'one login alone has a limit too');
  // A made-up token counts for the address, or everybody could ask without a limit.
  const made = await Promise.all(Array.from({ length: 6 }, (_, i) => ask('', `made.up.${i}`)));
  assert.deepEqual(made.map(({ status }) => status).sort(), [401, 401, 401, 401, 401, 429]);
});

test('one visitor cannot try a password with ever new usernames', async () => {
  const login = (username, password = 'guess') => send('POST', '/auth/login', { body: { username, password } });
  // Right logins do not count, so a busy hospital is not locked out.
  for (let i = 0; i < 3; i++) assert.equal((await login('sam', PASSWORD)).status, 200);
  const statuses = (await Promise.all(Array.from({ length: 60 }, (_, i) => login(`name${i}`)))).map(({ status }) => status);
  assert.equal(statuses.filter((status) => status === 401).length, 50);
  assert.equal(statuses.filter((status) => status === 429).length, 10);
});

test('many guesses at the same moment do not get past the limit', async () => {
  const guesses = Array.from({ length: 25 }, () => send('POST', '/auth/login', { body: { username: 'sam', password: 'guess' } }));
  const statuses = (await Promise.all(guesses)).map(({ status }) => status);
  assert.equal(statuses.filter((status) => status === 401).length, 10);
});

test('changes are logged with who and what, failures and reading are not', async () => {
  const token = tokenFor('admin');
  await send('GET', '/ambulances', { token });
  await send('POST', '/ambulances', { token, body: { code: 'wrong', position: [0, 0] } });
  assert.deepEqual(entries, []);
  assert.equal((await send('POST', '/ambulances', { token, body: { code: 'AMB-9', position: [0, 0] } })).status, 201);
  await send('PATCH', '/hospitals/h', { token, body: { totalBeds: 5 } });
  await send('PATCH', '/simulation', { token, body: { speed: 1 } });
  assert.deepEqual(entries, [
    { by: 'admin', role: 'admin', action: 'ambulance.add', target: 'AMB-9', details: null },
    { by: 'admin', role: 'admin', action: 'hospital.update', target: 'Old Hospital', details: { totalBeds: 5 } },
    { by: 'admin', role: 'admin', action: 'simulation.update', target: null, details: { speed: 1 } },
  ]);
});

test('a new password never reaches the log', async () => {
  const answer = await send('POST', '/hospitals/h/password', { token: tokenFor('admin'), body: {} });
  const { password } = await answer.json();
  assert.ok(password);
  assert.deepEqual(entries.map(({ action, target }) => [action, target]), [['hospital.password', 'Old Hospital']]);
  assert.ok(!JSON.stringify(entries).includes(password));
});

test('logins of staff and hospitals are logged, those of drivers and unknown names are not', async () => {
  const login = (username, password) => send('POST', '/auth/login', { body: { username, password } });
  await login('sam', PASSWORD);
  await login('sam', 'guess');
  await login('care', PASSWORD);
  await login('driver', PASSWORD);
  await login('nobody', 'guess');
  assert.deepEqual(entries.map(({ by, action }) => [by, action]), [['sam', 'login'], ['sam', 'login.failed'], ['care', 'login']]);
  assert.ok(!JSON.stringify(entries).includes('guess'));
});

test('only an admin reads the log, with checked limits', async () => {
  for (const role of ['dispatcher', 'driver', 'hospital']) assert.equal((await send('GET', '/audit', { token: tokenFor(role) })).status, 403);
  assert.equal((await send('GET', '/audit')).status, 401);
  const token = tokenFor('admin');
  assert.deepEqual(await (await send('GET', `/audit?limit=10&before=${'a'.repeat(24)}`, { token })).json(), [{ limit: 10, before: 'a'.repeat(24) }]);
  for (const query of ['limit=0', 'limit=101', 'before=x', 'before=x&before=y']) {
    assert.equal((await send('GET', `/audit?${query}`, { token })).status, 400, query);
  }
});

test('every route that changes something is in the list of actions', () => {
  const prefix = { fleet: '', simulation: '/simulation', signals: '', traffic: '/traffic', phones: '/phones', hospital: '/hospital', emergencies: '/emergencies', races: '/races', registrations: '/registrations', routing: '/routes', users: '/users', areas: '/areas' };
  const folder = new URL('../src/http/routes/', import.meta.url);
  let found = 0;
  for (const file of readdirSync(folder)) {
    const name = file.replace('.js', '');
    if (['driver', 'analytics', 'city', 'coverage', 'overview', 'clientErrors', 'tracker', 'booking'].includes(name)) continue;
    assert.ok(name in prefix, `${file} is new: decide here if it needs the audit log`);
    let source = readFileSync(new URL(file, folder), 'utf8');
    // Visitors without a login use the first half of these two files.
    if (name === 'phones') source = source.slice(source.indexOf('phoneAdminRoutes'));
    if (name === 'registrations') source = source.slice(source.indexOf('registrationAdminRoutes'));
    for (const [, method, path] of source.matchAll(/router\.(post|patch|put|delete)\('([^']+)'/g)) {
      const full = (prefix[name] + path).replace(/\/$/, '').replace(/:\w+/g, 'x1');
      assert.notEqual(actionOf(method.toUpperCase(), full), undefined, `${method} ${full}`);
      found += 1;
    }
  }
  assert.equal(found, ACTIONS.length);
});

test('a visitor cannot open endless sockets or flood one', async () => {
  const hub = createHub({ server, allowedOrigins: ['http://site'], verifyToken: tokens.verify, getSnapshot: () => ({}), getRaceMessages: () => [], maxPerVisitor: 2 });
  const connect = () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws`, { origin: 'http://site' });
    socket.on('error', () => {});
    return { socket, opened: new Promise((resolve) => socket.on('open', resolve)), closed: new Promise((resolve) => socket.on('close', resolve)) };
  };
  const first = connect();
  const second = connect();
  await Promise.all([first.opened, second.opened]);
  assert.equal(await connect().closed, TOO_MANY);

  first.socket.send(JSON.stringify({ type: 'auth', payload: { token: tokenFor('admin') } }));
  for (let i = 0; i < 70; i++) first.socket.send('{}');
  assert.equal(await first.closed, TOO_MANY);
  // Each login has its own places, so phones behind one address do not take them from each other.
  const phones = [];
  for (const role of ['admin', 'dispatcher', 'driver']) {
    for (let i = 0; i < 2; i++) {
      const phone = connect();
      phones.push(phone);
      await phone.opened;
      const welcome = new Promise((resolve) => phone.socket.once('message', resolve));
      phone.socket.send(JSON.stringify({ type: 'auth', payload: { token: tokenFor(role) } }));
      assert.match(String(await welcome), /auth\.ok/);
    }
  }
  const tooMany = connect();
  await tooMany.opened;
  tooMany.socket.send(JSON.stringify({ type: 'auth', payload: { token: tokenFor('admin') } }));
  assert.equal(await tooMany.closed, TOO_MANY);
  phones.forEach(({ socket }) => socket.close());
  await Promise.all(phones.map(({ closed }) => closed));
  const again = connect(); // its place is free again
  await again.opened;
  second.socket.close();
  again.socket.close();
  await Promise.all([second.closed, again.closed]);
  hub.close();
});
