// Logging out ends the login on the server, so a copied token is worth nothing afterwards.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { hashPassword } from '../src/auth/passwords.js';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { createApp } from '../src/http/app.js';
import { memoryUsers, squareGraph } from './helpers.js';

const tokens = createTokens('x'.repeat(40));
const sam = { id: 'u1', username: 'sam', role: 'dispatcher' };

test('only this one login ends, not the others of the same person', () => {
  const closed = [];
  const saved = [];
  const sessions = createSessions({ tokens, onEndOne: (id) => closed.push(id), saveEnded: (entry) => saved.push(entry) });
  const [here, there] = [sessions.sign(sam), sessions.sign(sam)];
  const user = sessions.verify(here);
  sessions.endOne(user);
  assert.equal(sessions.verify(here), null);
  assert.equal(sessions.verify(there).username, 'sam');
  assert.deepEqual(closed, [user.loginId]);
  assert.deepEqual(saved, [{ id: user.loginId, until: new Date(user.expiresAt) }]);
});

test('it stays ended after a restart, and is forgotten once the token has expired anyway', () => {
  const token = tokens.sign(sam);
  const { loginId, expiresAt } = tokens.verify(token);
  assert.equal(createSessions({ tokens, ended: [{ id: loginId, until: new Date(expiresAt) }] }).verify(token), null);
  const sessions = createSessions({ tokens, ended: [{ id: 'old', until: new Date(Date.now() - 1000) }] });
  sessions.endOne({ loginId: 'new', expiresAt: Date.now() + 1000 });
  assert.equal(sessions.countEnded(), 1);
});

test('over HTTP: log out, and the same token is refused', async (t) => {
  const entries = [];
  const server = createServer(createApp({
    graph: squareGraph(), runner: { getWorld: () => ({ hospitals: [], ambulances: [], emergencies: [] }) }, tokens, allowedOrigins: [], pingDb: async () => {},
    users: memoryUsers([{ ...sam, passwordHash: await hashPassword('right-password') }]),
    audit: { record: (entry) => entries.push(entry), list: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = (method, path, token, body) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  });
  const { token } = await (await send('POST', '/auth/login', null, { username: 'sam', password: 'right-password' })).json();
  assert.equal((await send('GET', '/auth/me', token)).status, 200);
  assert.equal((await send('POST', '/auth/logout', token)).status, 204);
  assert.equal((await send('GET', '/auth/me', token)).status, 401);
  assert.equal((await send('POST', '/auth/logout', token)).status, 401);
  assert.deepEqual(entries.map(({ action }) => action), ['login', 'logout']);
});
