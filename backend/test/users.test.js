// An admin manages dispatchers and sees the overview.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { verifyPassword } from '../src/auth/passwords.js';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { createApp } from '../src/http/app.js';
import { liveOverview } from '../src/http/routes/overview.js';
import { memoryUsers, squareGraph } from './helpers.js';

const graph = squareGraph();
const setup = {
  ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }, { id: 'amb2', code: 'AMB-2', nodeId: 'b', duty: 'OFF' }],
  hospitals: [{ id: 'h1', name: 'Hospital', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 4 }],
};

test('the overview counts the live city', () => {
  let world = createWorld(graph, setup);
  assert.deepEqual(liveOverview(world).ambulances, { total: 2, free: 1, onTrip: 0 });
  for (const id of ['e1', 'e2']) world = createEmergency(graph, world, { id, type: 'other', severity: id === 'e1' ? 1 : 3, nodeId: 'c' }).world;
  assert.deepEqual(liveOverview(tick(graph, world).world), {
    ambulances: { total: 2, free: 0, onTrip: 1 }, emergencies: { open: 2, waiting: 1, critical: 1 }, beds: { free: 3, total: 5 },
  });
});

test('an admin adds, disables and resets dispatchers, but no one else', async (t) => {
  const users = memoryUsers([{ id: 'boss', username: 'admin', role: 'admin' }, { id: 'd1', username: 'driver1', role: 'driver', passwordHash: 'secret' }]);
  const sessions = createSessions({ tokens: createTokens('x'.repeat(40)) });
  const entries = [];
  const server = createServer(createApp({
    graph, users, sessions, allowedOrigins: [], pingDb: async () => { throw new Error('down'); }, countClients: () => 3,
    runner: { getWorld: () => createWorld(graph, setup) },
    analytics: { emergencyCounts: async () => ({ total: 2, completed: 1, cancelled: 1, interrupted: 0 }), tripSummary: async () => ({ averageResponseSeconds: 90 }) },
    audit: { record: (entry) => entries.push(entry), list: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const admin = sessions.sign({ id: 'boss', username: 'admin', role: 'admin' });
  const send = async (method, path, body, token = admin) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  };

  const added = await send('POST', '/users', {});
  assert.equal(added.status, 201);
  const saved = users.list.at(-1);
  assert.deepEqual([saved.username, saved.role], ['dispatcher-1', 'dispatcher']);
  assert.ok(await verifyPassword(added.body.password, saved.passwordHash));

  const list = await send('GET', '/users');
  assert.deepEqual(Object.keys(list.body[0]), ['id', 'username', 'role', 'disabled']);
  assert.ok(!JSON.stringify(list.body).includes('secret'));

  const login = sessions.sign({ id: saved.id, username: saved.username, role: 'dispatcher' });
  assert.equal((await send('PATCH', `/users/${saved.id}`, { disabled: true })).status, 204);
  assert.equal((await send('GET', '/users', undefined, login)).status, 401, 'the open login ends at once');
  assert.equal((await send('PATCH', `/users/${saved.id}`, { disabled: 'yes' })).status, 400);
  const reset = await send('POST', `/users/${saved.id}/password`, {});
  assert.notEqual(reset.body.password, added.body.password);
  assert.equal((await send('PATCH', '/users/boss', { disabled: true })).status, 409, 'not the own login');
  assert.equal((await send('PATCH', '/users/d1', { disabled: true })).status, 404, 'drivers belong to their hospital');

  assert.deepEqual(entries.map(({ action }) => action), ['dispatcher.add', 'dispatcher.update', 'dispatcher.password']);
  assert.ok(!JSON.stringify(entries).includes(reset.body.password));

  const { body } = await send('GET', '/overview');
  assert.deepEqual([body.system.databaseMs, body.system.clients, body.saved.averageResponseSeconds], [null, 3, 90]);
});
