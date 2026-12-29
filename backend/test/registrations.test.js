// Registers a hospital over HTTP with storage in memory, up to the driver's login.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, beforeEach, test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const tokens = createTokens('x'.repeat(40));
const admin = tokens.sign({ id: 'a', username: 'admin', role: 'admin' });
let server, runner, saved, usersFail;

/** Storage like the real one: unique names, and switched off instead of deleted. */
function named(field, start) {
  const list = start.map((item) => ({ ...item, active: true }));
  return {
    list,
    listActive: async () => list.filter(({ active }) => active),
    async create(fields) {
      if (list.some((item) => item[field] === fields[field] && item.active)) return null;
      const item = { ...fields, id: `${field}${list.length}`, active: true };
      list.push(item);
      return item;
    },
    update: async (id, changes) => Object.assign(list.find((item) => item.id === id), changes),
  };
}

beforeEach(async () => {
  server?.close();
  usersFail = false;
  const hospital = { id: 'h', name: 'Old Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 };
  saved = { registrations: [], users: new Map(), ambulances: named('code', [{ id: 'a1', code: 'AMB-1', homeNodeId: 'a' }]), hospitals: named('name', [hospital]) };
  runner = createSimRunner({
    graph, onState() {}, onEvents() {}, onError: assert.fail,
    world: createWorld(graph, { ambulances: [{ id: 'a1', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] }),
  });
  const app = createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {},
    ambulances: saved.ambulances, hospitals: saved.hospitals,
    users: {
      findByUsername: async (name) => saved.users.get(name) ?? null,
      async upsertMany(users) {
        if (usersFail) throw new Error('database lost');
        for (const user of users) saved.users.set(user.username, { id: user.username, ...user });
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
const good = { name: 'New Hospital', position: place, specialties: ['cardiac'], totalBeds: 4, ambulances: [place, place], driverPassword: 'drive-safely' };

test('nothing changes until an admin approves, then drivers can log in', async () => {
  const before = runner.getWorld();
  const { status, body: { code } } = await send('/registrations', good);
  assert.equal(status, 201);
  assert.equal(runner.getWorld(), before);
  assert.ok(!JSON.stringify(saved.registrations).includes(code) && !JSON.stringify(saved.registrations).includes('drive-safely'));
  assert.deepEqual((await send('/registrations/status', { code })).body, { status: 'PENDING', name: 'New Hospital', ambulanceCount: 2, drivers: [] });
  assert.equal((await send('/auth/login', { username: 'driver2', password: 'drive-safely' })).status, 401);

  assert.equal((await send('/registrations/r0/approve', {}, admin)).status, 200);
  const world = runner.getWorld();
  assert.deepEqual(world.ambulances.map((item) => item.code), ['AMB-1', 'AMB-2', 'AMB-3']);
  assert.equal(world.hospitals[1].freeBeds, 4);
  assert.deepEqual(world.ambulances.map(({ duty }) => duty), ['SIMULATED', 'OFF', 'OFF'], 'no calls before the driver is ready');
  assert.equal(saved.ambulances.list[1].hospitalId, saved.hospitals.list[1].id);
  const { body } = await send('/registrations/status', { code });
  assert.equal(body.status, 'APPROVED');
  assert.deepEqual(body.drivers, [{ code: 'AMB-2', username: 'driver2' }, { code: 'AMB-3', username: 'driver3' }]);
  assert.ok(!JSON.stringify(body).includes('Hash'));
  const login = await send('/auth/login', { username: 'driver3', password: 'drive-safely' });
  assert.equal(login.body.user.ambulanceId, world.ambulances[2].id);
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
    { ambulances: Array(6).fill(place) }, { driverPassword: 'short' }, { driverPassword: { $ne: null } }, { status: 'APPROVED' },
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
