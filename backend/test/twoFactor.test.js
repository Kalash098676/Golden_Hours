// A second secret beside the password: a code from an app on the phone.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { hashPassword } from '../src/auth/passwords.js';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { codeAt, createVault, findStep, newSecret, setupLink } from '../src/auth/twoFactor.js';
import { createApp } from '../src/http/app.js';
import { memoryUsers, squareGraph } from './helpers.js';

const SECRET = 'x'.repeat(40);
const PASSWORD = 'right-password';
const passwordHash = await hashPassword(PASSWORD);
const stepNow = () => Math.floor(Date.now() / 30_000);

test('the codes are those of the standard (RFC 6238, last 6 digits)', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // "12345678901234567890"
  for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']]) {
    assert.equal(codeAt(secret, Math.floor(seconds / 30)), code);
  }
});

test('a code counts one step earlier and later, because clocks differ, but no further', () => {
  const secret = newSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  assert.notEqual(secret, newSecret());
  const now = 1000 * 30_000;
  for (const step of [999, 1000, 1001]) assert.equal(findStep(secret, codeAt(secret, step), now), step);
  for (const step of [997, 1003]) assert.notEqual(findStep(secret, codeAt(secret, step), now), step);
  for (const wrong of ['', '12345', 'abcdef', null, 123456, '1234567']) assert.equal(findStep(secret, wrong, now), null);
  assert.match(setupLink('admin', secret), /^otpauth:\/\/totp\/GoldenHour:admin\?secret=[A-Z2-7]{32}&issuer=GoldenHour$/);
});

test('the database holds the secret only encrypted', () => {
  const vault = createVault(SECRET);
  const sealed = vault.seal('MY-SECRET');
  assert.doesNotMatch(sealed, /MY-SECRET/);
  assert.equal(vault.open(sealed), 'MY-SECRET');
  assert.throws(() => createVault('y'.repeat(40)).open(sealed));
});

async function start(t, { realOnly = false } = {}) {
  const users = memoryUsers([['u1', 'root', 'admin'], ['u2', 'sam', 'dispatcher'], ['u3', 'care', 'hospital'], ['u4', 'ann', 'driver']].map(([id, username, role]) => ({ id, username, role, passwordHash })));
  const tokens = createTokens(SECRET);
  const sessions = createSessions({ tokens });
  const entries = [];
  const server = createServer(createApp({
    graph: squareGraph(), runner: { getWorld: () => ({ hospitals: [], ambulances: [], emergencies: [] }) }, sessions, vault: createVault(SECRET), users, realOnly,
    allowedOrigins: [], pingDb: async () => {}, audit: { record: (entry) => entries.push(entry), list: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (method, path, token, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    });
    const answer = await response.json().catch(() => null);
    return { status: response.status, body: answer, code: answer?.error?.code };
  };
  const logIn = (username, extra = {}) => send('POST', '/auth/login', null, { username, password: PASSWORD, ...extra });
  return { users, sessions, send, logIn, entries };
}
/** Sets up the second step like a person does. Returns the secret and the new login. */
async function setUp({ send }, token, body = {}) {
  const { body: { secret } } = await send('POST', '/auth/two-factor/start', token, body);
  const { status, body: login } = await send('POST', '/auth/two-factor/confirm', token, { code: codeAt(secret, stepNow()) });
  assert.equal(status, 200);
  return { secret, login };
}

test('real ambulances: staff must set it up before they can do anything else', async (t) => {
  const app = await start(t, { realOnly: true });
  for (const username of ['root', 'sam', 'care']) {
    const { status, body } = await app.logIn(username);
    assert.deepEqual([status, body.user.mustSetUp], [200, true]);
    assert.equal((await app.send('GET', '/users', body.token)).status, 401);
    assert.equal((await app.send('GET', '/auth/me', body.token)).status, 401);
    assert.equal(app.sessions.verify(body.token), null, 'no live data either');
    const { login } = await setUp(app, body.token);
    assert.equal(login.user.mustSetUp, undefined);
    assert.equal((await app.send('GET', '/auth/me', login.token)).status, 200);
    assert.equal((await app.send('POST', '/auth/two-factor/start', body.token, {})).status, 401, 'the first token is used up');
  }
  assert.equal((await app.logIn('ann')).body.user.mustSetUp, undefined, 'a driver has only the own job');
});

test('afterwards the password alone is not enough, and no code works twice', async (t) => {
  const app = await start(t, { realOnly: true });
  const { secret } = await setUp(app, (await app.logIn('sam')).body.token);
  assert.equal((await app.logIn('sam')).code, 'CODE_NEEDED');
  assert.equal((await app.logIn('sam', { code: '000000' })).code, 'WRONG_CODE');
  assert.equal((await app.logIn('sam', { code: codeAt(secret, stepNow()) })).code, 'WRONG_CODE', 'it was used for the setup');
  const next = codeAt(secret, stepNow() + 1);
  assert.equal((await app.logIn('sam', { code: next })).status, 200);
  assert.equal((await app.logIn('sam', { code: next })).code, 'WRONG_CODE');
  assert.equal((await app.logIn('sam', { password: 'wrong-password', code: next })).code, 'WRONG_LOGIN', 'a wrong password says nothing about codes');
  assert.ok(!JSON.stringify(app.entries).includes(secret));
});

test('a lost phone: another admin resets the step, also for the main login of a hospital', async (t) => {
  const app = await start(t, { realOnly: true });
  const { login: admin } = await setUp(app, (await app.logIn('root')).body.token);
  const { login: hospital } = await setUp(app, (await app.logIn('care')).body.token);
  assert.equal((await app.logIn('care')).code, 'CODE_NEEDED');
  assert.equal((await app.send('DELETE', '/users/u3/two-factor', hospital.token)).status, 403);
  assert.equal((await app.send('DELETE', '/users/u3/two-factor', admin.token)).status, 204);
  assert.equal((await app.send('GET', '/auth/me', hospital.token)).status, 401, 'the lost phone is logged out');
  assert.equal((await app.logIn('care')).body.user.mustSetUp, true, 'the next login needs a new app');
  assert.ok(app.entries.some(({ action, target }) => action === 'dispatcher.twoFactor' && target === 'care'));
  for (const [id, status] of [['u1', 409], ['u4', 404], ['nobody', 404]]) assert.equal((await app.send('DELETE', `/users/${id}/two-factor`, admin.token)).status, status, id);
});

test('codes cannot be guessed, also not from many addresses', async (t) => {
  const app = await start(t, { realOnly: true });
  await setUp(app, (await app.logIn('sam')).body.token);
  const answers = [];
  for (let i = 0; i < 12; i++) answers.push((await app.logIn('sam', { code: String(100000 + i) })).status);
  assert.equal(answers.at(-1), 429);
  assert.ok(answers.filter((status) => status === 401).length <= 10);
});

test('the simulation: nobody has to, and only an admin can, with the password again', async (t) => {
  const app = await start(t);
  const { token } = (await app.logIn('root')).body;
  assert.equal((await app.send('GET', '/auth/me', token)).status, 200);
  assert.equal((await app.send('POST', '/auth/two-factor/start', token, {})).status, 400);
  assert.equal((await app.send('POST', '/auth/two-factor/start', token, { password: 'wrong-password' })).status, 400, 'not 401, which would log the page out');
  assert.equal((await app.send('POST', '/auth/two-factor/start', (await app.logIn('sam')).body.token, { password: PASSWORD })).status, 403, 'the demo dispatcher is shared');
  const { login } = await setUp(app, token, { password: PASSWORD });
  assert.equal((await app.send('GET', '/auth/me', token)).status, 401, 'older logins end');
  assert.equal((await app.logIn('root')).code, 'CODE_NEEDED');
  assert.equal((await app.logIn('care')).body.user.mustSetUp, undefined);
  assert.equal((await app.send('POST', '/auth/two-factor/start', (await app.logIn('care')).body.token, { password: PASSWORD })).status, 403);
  assert.equal((await app.send('POST', '/auth/two-factor/start', login.token, { password: PASSWORD })).status, 409);
});

test('a wrong first code turns nothing on', async (t) => {
  const app = await start(t);
  const { token } = (await app.logIn('root')).body;
  assert.equal((await app.send('POST', '/auth/two-factor/confirm', token, { code: '123456' })).status, 409, 'not started');
  await app.send('POST', '/auth/two-factor/start', token, { password: PASSWORD });
  assert.equal((await app.send('POST', '/auth/two-factor/confirm', token, { code: '000000' })).status, 400);
  assert.equal((await app.logIn('root')).status, 200);
});
