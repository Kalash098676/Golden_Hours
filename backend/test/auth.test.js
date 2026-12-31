import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from '../src/auth/passwords.js';
import { createTokens } from '../src/auth/tokens.js';
import { createLimiter } from '../src/http/rateLimit.js';

test('passwords: right and wrong ones, and equal passwords get different hashes', async () => {
  const [first, second] = await Promise.all([hashPassword('correct horse'), hashPassword('correct horse')]);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('correct horse', first), true);
  assert.equal(await verifyPassword('Correct horse', first), false);
});

test('tokens: valid, changed, signed by someone else, unsigned and missing', () => {
  const tokens = createTokens('a'.repeat(32));
  const token = tokens.sign({ id: 'u1', username: 'sam', role: 'driver', ambulanceId: 'a1' });
  const { expiresAt, loginId, ...user } = tokens.verify(token);
  assert.deepEqual(user, { id: 'u1', username: 'sam', role: 'driver', ambulanceId: 'a1' });
  assert.ok(expiresAt > Date.now());
  assert.notEqual(loginId, tokens.verify(tokens.sign({ id: 'u1', username: 'sam', role: 'driver' })).loginId, 'each login has its own id');

  const [header, body, signature] = token.split('.');
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const asAdmin = encode({ ...JSON.parse(Buffer.from(body, 'base64url')), role: 'admin' });
  assert.equal(tokens.verify(`${header}.${asAdmin}.${signature}`), null);
  assert.equal(tokens.verify(`${encode({ alg: 'none', typ: 'JWT' })}.${asAdmin}.`), null);
  assert.equal(createTokens('b'.repeat(32)).verify(token), null);
  assert.equal(tokens.verify(undefined), null);
});

test('the limiter blocks one key after too many tries, until time passes', () => {
  let time = 0;
  const limiter = createLimiter({ max: 3, windowMs: 1000, now: () => time });
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.isBlocked('sam'), false);
    limiter.add('sam');
  }
  assert.equal(limiter.isBlocked('sam'), true);
  assert.equal(limiter.isBlocked('alex'), false);
  time = 1001;
  assert.equal(limiter.isBlocked('sam'), false);
});
