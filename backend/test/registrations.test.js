// Registers a hospital over HTTP with storage in memory, up to its login.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, beforeEach, test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { memoryNamed, memoryUsers, squareGraph } from './helpers.js';

const graph = squareGraph();
const tokens = createTokens('x'.repeat(40));
const admin = tokens.sign({ id: 'a', username: 'admin', role: 'admin' });
const NO_PASSWORD = `00:${'0'.repeat(128)}`;
let server, runner, saved, usersFail;

beforeEach(async () => {
  server?.close();
  usersFail = false;
  const hospital = { id: 'h', name: 'Old Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 };
  saved = { registrations: [], users: memoryUsers([{ id: 'old', username: 'driver2', role: 'driver', ambulanceId: 'gone', passwordHash: NO_PASSWORD }]), ambulances: memoryNamed('code', [{ id: 'a1', code: 'AMB-1', homeNodeId: 'a' }]), hospitals: memoryNamed('name', [hospital]) };
  runner = createSimRunner({
    graph, onState() {}, onEvents() {}, onError: assert.fail,
    world: createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] }),
  });
  const app = createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {},
    ambulances: saved.ambulances, hospitals: saved.hospitals,
    users: {
      ...saved.users,
      async insert(user) {
        if (usersFail) throw new Error('database lost');
        return saved.users.insert(user);
      },
    },
    registrations: {
      create: async (fields) => { saved.registrations.push({ ...fields, id: `r${saved.registrations.length}`, status: 'PENDING' }); },
      findByCodeHash: async (hash) => saved.registrations.find(({ codeHash }) => codeHash === hash) ?? null,
      listPending: async () => saved.registrations.filter(({ status }) => status === 'PENDING'),
      async move(id, from, to, changes) {
        const item = saved.registrations.find((each) => each.id === id && each.status === from);
        return item ? { ...Object.assign(item, changes, { status: to }) } : null;
      },
    },
  });
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => server.close());

const send = async (path, body, token) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method: 'POST', body: JSON.stringify(body ?? {}),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
};
const place = [0, 0];
const good = { name: 'New Hospital', position: place, specialties: ['cardiac'], totalBeds: 4, ambulances: [place, place], password: 'drive-safely' };

test('nothing changes until an admin approves, then the hospital can log in', async () => {
  const before = runner.getWorld();
  const { status, body: { code } } = await send('/registrations', good);
  assert.equal(status, 201);
  assert.equal(runner.getWorld(), before);
  assert.ok(!JSON.stringify(saved.registrations).includes(code) && !JSON.stringify(saved.registrations).includes('drive-safely'));
  assert.deepEqual((await send('/registrations/status', { code })).body, { status: 'PENDING', name: 'New Hospital', ambulanceCount: 2, username: null });
  assert.equal((await send('/auth/login', { username: 'hospital1', password: 'drive-safely' })).status, 401);

  assert.equal((await send('/registrations/r0/approve', {}, admin)).status, 200);
  const world = runner.getWorld();
  assert.deepEqual(world.ambulances.map((item) => item.code), ['AMB-1', 'AMB-2', 'AMB-3']);
  assert.equal(world.hospitals[1].freeBeds, 4);
  assert.deepEqual(world.ambulances.map(({ duty }) => duty), ['SIMULATED', 'NEW', 'NEW'], 'no calls before the driver is ready');
  assert.equal(saved.ambulances.list[1].hospitalId, saved.hospitals.list[1].id);
  const { body } = await send('/registrations/status', { code });
  assert.equal(body.status, 'APPROVED');
  assert.equal(body.username, 'hospital1');
  assert.ok(!JSON.stringify(body).includes('Hash'));
  const login = await send('/auth/login', { username: 'hospital1', password: 'drive-safely' });
  assert.equal(login.body.user.role, 'hospital');
  assert.equal((await send('/auth/login', { username: 'driver2', password: 'drive-safely' })).status, 401, 'drivers get their own password later');
  assert.equal((await send('/registrations/r0/approve', {}, admin)).status, 404); // only once
});

test('a rejected request adds nothing and forgets the password', async () => {
  const { body: { code } } = await send('/registrations', good);
  assert.equal((await send('/registrations/r0/reject', {}, admin)).status, 204);
  assert.equal((await send('/registrations/status', { code })).body.status, 'REJECTED');
  assert.equal(saved.registrations[0].passwordHash, null);
  assert.equal(runner.getWorld().hospitals.length, 1);
});

test('a failed approval leaves nothing behind and can be repeated', async () => {
  await send('/registrations', good);
  usersFail = true;
  const { error } = console;
  console.error = () => {}; // the server reports the failure
  assert.equal((await send('/registrations/r0/approve', {}, admin)).status, 500);
  console.error = error;
  assert.equal(runner.getWorld().hospitals.length, 1);
  assert.equal((await saved.hospitals.listActive()).length, 1);
  assert.equal((await saved.ambulances.listActive()).length, 1);
  usersFail = false;
  assert.equal((await send('/registrations/r0/approve', {}, admin)).status, 200);
});

test('bad requests are refused', async () => {
  const bad = [
    { name: 'x' }, { position: [50, 50] }, { specialties: ['magic'] }, { totalBeds: 0 }, { ambulances: [] },
    { ambulances: Array(6).fill(place) }, { password: 'short' }, { password: { $ne: null } }, { status: 'APPROVED' },
  ];
  for (const change of bad) assert.equal((await send('/registrations', { ...good, ...change })).status, 400, JSON.stringify(change));
  assert.equal((await send('/registrations', { ...good, name: 'old hospital' })).status, 409);
  assert.equal((await send('/registrations/status', { code: 'guess' })).status, 404);
  assert.equal((await send('/registrations/status', { code: { $ne: null } })).status, 400);
  assert.equal(saved.registrations.length, 0);
});

test('a flood of registrations is stopped', async () => {
  const statuses = [];
  for (let i = 0; i < 21; i++) statuses.push((await send('/registrations', { ...good, name: `Hospital ${i}` })).status);
  assert.deepEqual(statuses, [...Array(20).fill(201), 429]);
});

test('when an old record is used again, its old logins end', async () => {
  saved.hospitals.list.push({ id: 'closed', name: 'New Hospital', active: false });
  saved.ambulances.list.push({ id: 'gone', code: 'AMB-2', active: false });
  saved.users.list.push({ id: 'before', username: 'hospital1', role: 'hospital', hospitalId: 'closed', passwordHash: NO_PASSWORD });
  const oldLogin = tokens.sign({ id: 'old', username: 'driver2', role: 'driver', ambulanceId: 'gone' });
  await send('/registrations', good);
  assert.notEqual((await send('/driver/confirm', {}, oldLogin)).status, 401);
  const { body } = await send('/registrations/r0/approve', {}, admin);
  assert.equal(body.username, 'hospital2');
  assert.deepEqual(saved.users.list.map(({ disabled = false }) => disabled), [true, true, false]);
  assert.equal((await send('/driver/confirm', {}, oldLogin)).status, 401);
});
