// One account per person, so that the activity log can say who did something.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { hashPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { accountsToSeed } from '../src/core/seedData.js';
import { createApp } from '../src/http/app.js';
import { memoryNamed, memoryUsers, squareGraph } from './helpers.js';

const hospital = { id: 'h1', name: 'H', nodeId: 'a', specialties: ['general'], totalBeds: 2, freeBeds: 2, plan: { name: 'trial', since: new Date(), until: new Date(Date.now() + 1e9) } };
const root = { id: 'u0', username: 'admin', role: 'admin' };

async function start(t, realOnly = false) {
  const passwordHash = await hashPassword('right-password');
  const users = memoryUsers([
    { ...root, passwordHash }, { id: 's1', username: 'dispatcher', role: 'dispatcher', passwordHash }, { id: 's2', username: 'driver1', role: 'driver', ambulanceId: 'a', passwordHash },
    { id: 's3', username: 'hospital1', role: 'hospital', hospitalId: 'h1', passwordHash }, { id: 's4', username: 'amb7-1', role: 'driver', ambulanceId: 'b', passwordHash },
  ]);
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph: squareGraph(), runner: { getWorld: () => ({ hospitals: [hospital], ambulances: [], emergencies: [] }) }, tokens, users, realOnly, hospitals: memoryNamed('name', [hospital]), allowedOrigins: [], pingDb: async () => {},
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (method, path, body, user = root) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(user && { Authorization: `Bearer ${tokens.sign(user)}` }) },
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { users, send, logIn: (username) => send('POST', '/auth/login', { username, password: 'right-password' }, null) };
}

test('an admin adds a login for each person: dispatcher, admin or hospital staff', async (t) => {
  const { users, send } = await start(t);
  for (const [body, username] of [
    [{ person: 'Test Person A' }, 'dispatcher-1'], [{ role: 'admin', person: 'Test Person B' }, 'admin-1'], [{ role: 'hospital', hospitalId: 'h1', person: 'Test Person C' }, 'staff-1'],
  ]) {
    const { status, body: login } = await send('POST', '/users', body);
    assert.deepEqual([status, login.username], [201, username]);
    assert.equal(users.list.at(-1).person, body.person);
  }
  assert.equal((await send('GET', '/users')).body.at(-1).person, 'Test Person C');
  for (const body of [{ role: 'driver' }, { role: 'hospital' }, { role: 'admin', hospitalId: 'h1' }, { person: '' }, { person: 'x'.repeat(61) }, { person: 5 }]) {
    assert.equal((await send('POST', '/users', body)).status, 400, JSON.stringify(body));
  }
});

test('with real ambulances a login without a person is refused', async (t) => {
  const { send } = await start(t, true);
  assert.equal((await send('POST', '/users', {})).status, 400);
  assert.equal((await send('POST', '/users', { person: 'Test Person A' })).status, 201);
});

test('nobody can lock out themselves, and the login of a hospital stays with the hospital', async (t) => {
  const { users, send } = await start(t);
  await send('POST', '/users', { role: 'admin' });
  await send('POST', '/users', { role: 'hospital', hospitalId: 'h1' });
  const [other, staff] = users.list.slice(-2);
  assert.equal((await send('PATCH', `/users/${root.id}`, { disabled: true })).status, 409);
  for (const { id } of [other, staff]) assert.equal((await send('PATCH', `/users/${id}`, { disabled: true })).status, 204);
  assert.equal((await send('PATCH', '/users/s3', { disabled: true })).status, 404);
  assert.equal((await send('PATCH', '/users/s4', { disabled: true })).status, 404);
  staff.disabled = false;
  assert.equal((await users.updateHospitalAccount('h1', {})).username, 'hospital1', 'a new password for the hospital never goes to one of its staff');
});

test('an admin can reset the second step of someone who lost the phone, but not their own', async (t) => {
  const { users, send } = await start(t);
  users.list[1].twoFactor = { secret: 'sealed', lastStep: 1 };
  assert.equal((await send('GET', '/users')).body[1].twoFactor, true);
  assert.equal((await send('DELETE', '/users/s1/two-factor')).status, 204);
  assert.equal(users.list[1].twoFactor, undefined);
  assert.equal((await send('DELETE', `/users/${root.id}/two-factor`)).status, 409);
});

test('with real ambulances nobody can use the shared logins of the demo', async (t) => {
  const real = await start(t, true);
  for (const name of ['dispatcher', 'driver1']) assert.equal((await real.logIn(name)).status, 401, name);
  for (const name of ['admin', 'hospital1', 'amb7-1']) assert.equal((await real.logIn(name)).status, 200, name);
  assert.equal((await (await start(t)).logIn('dispatcher')).status, 200, 'the demo as before');
});

test('seeding for real ambulances makes only the admin', () => {
  const fleet = [{ id: 'a', code: 'AMB-1' }];
  assert.deepEqual(accountsToSeed(fleet, true).map(({ username }) => username), ['admin']);
  assert.deepEqual(accountsToSeed(fleet, false), [{ username: 'admin', role: 'admin' }, { username: 'dispatcher', role: 'dispatcher' }, { username: 'driver1', role: 'driver', ambulanceId: 'a' }]);
});
