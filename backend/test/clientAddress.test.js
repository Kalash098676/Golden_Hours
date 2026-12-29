import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { hashPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { authRoutes } from '../src/http/auth.js';
import { clientAddress } from '../src/http/clientAddress.js';
import { errorHandler } from '../src/http/errors.js';

const PROXY = '10.0.0.7';
const EDGE = '172.70.1.2'; // Cloudflare
const from = (forwarded, socket = PROXY, behindProxy = true) => (
  clientAddress({ socket: { remoteAddress: socket }, headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded } }, behindProxy)
);

test('behind a proxy, visitors are told apart, however many known proxies there are', () => {
  for (const way of ['203.0.113.5', `203.0.113.5, ${EDGE}`, `203.0.113.5, ${EDGE}, 10.1.2.3`]) assert.equal(from(way), '203.0.113.5');
  assert.notEqual(from(`203.0.113.5, ${EDGE}`), from(`203.0.113.6, ${EDGE}`));
});

test('a visitor cannot choose an address by sending the header', () => {
  for (const fake of ['198.51.100.9', EDGE, PROXY, `198.51.100.9, ${EDGE}`, 'nonsense', '']) {
    assert.equal(from(`${fake}, 203.0.113.5, ${EDGE}, 10.1.2.3`), '203.0.113.5', fake);
  }
  // Coming through another Cloudflare service does not help either.
  assert.equal(from(`198.51.100.9, 172.71.9.9, ${EDGE}`), '172.71.9.9');
});

test('without a proxy the header is ignored', () => {
  assert.equal(from('198.51.100.9', '203.0.113.5', false), '203.0.113.5');
  assert.equal(from('198.51.100.9', '::ffff:127.0.0.1', false), '127.0.0.1');
  assert.equal(from('198.51.100.9', '203.0.113.5'), '203.0.113.5'); // a direct visitor who adds the header
});

test('a missing or broken header never crashes', () => {
  assert.equal(from(undefined), PROXY);
  assert.equal(from('nonsense'), PROXY);
});

test('one IPv6 network counts as one visitor', () => {
  assert.equal(from('2001:db8:1:2::5'), from('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
  assert.notEqual(from('2001:db8:1:2::5'), from('2001:db8:1:3::5'));
  assert.equal(from('2001:db8::1'), '2001:db8:0:0::/64');
});

test('a stranger who fails to log in does not lock out the real user', async (t) => {
  const passwordHash = await hashPassword('right-password');
  const app = express().use(express.json()).use(authRoutes({
    users: { findByUsername: async () => ({ id: 'u', username: 'sam', role: 'admin', passwordHash }) },
    tokens: createTokens('x'.repeat(40)),
    behindProxy: true,
  }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const login = async (forwarded, password) => (await fetch(`http://127.0.0.1:${server.address().port}/login`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': forwarded }, body: JSON.stringify({ username: 'sam', password }),
  })).status;

  // The stranger pretends to be the user, and changes the fake part every time.
  const attempts = await Promise.all(Array.from({ length: 10 }, (_, i) => login(`198.51.100.${i}, 203.0.113.5, ${EDGE}`, 'guess')));
  assert.ok(attempts.every((status) => status === 401));
  assert.equal(await login(`198.51.100.77, 203.0.113.5, ${EDGE}`, 'right-password'), 429);
  assert.equal(await login(`198.51.100.1, ${EDGE}`, 'right-password'), 200);
});
