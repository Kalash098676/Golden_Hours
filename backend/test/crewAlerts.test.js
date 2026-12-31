// Waking a crew for a call. The push services and the SMS service here are FAKE: no real phone was ever woken.

import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { createCrewAlerts } from '../src/sim/crewAlerts.js';
import { createPush, isPushAddress, isPushKey, newPushKey, publicPushKey } from '../src/sim/push.js';
import { createSms } from '../src/sim/sms.js';

const PHONE = 'https://fcm.googleapis.com/fcm/send/FAKE-1';
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

test('a push message is signed for its service and says nothing about the call', async () => {
  const privateKey = newPushKey();
  const asked = [];
  const push = createPush({ privateKey, site: 'https://site.test', now: () => 1_800_000_000_000, ask: async (url, options) => { asked.push([url, options]); return new globalThis.Response(null, { status: 201 }); } });
  assert.equal(await push(PHONE), true);
  const [[url, { method, body, headers }]] = asked;
  assert.deepEqual([url, method, body, headers.TTL, headers.Urgency], [PHONE, 'POST', undefined, '30', 'high']);
  const [, token, key] = headers.Authorization.match(/^vapid t=(\S+), k=(\S+)$/);
  assert.equal(key, publicPushKey(privateKey));
  const [head, content, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(content, 'base64url')), { aud: 'https://fcm.googleapis.com', exp: 1_800_003_600, sub: 'https://site.test' });
  const point = Buffer.from(key, 'base64url');
  const publicKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${head}.${content}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
});

test('the server sends only to known push services', async () => {
  for (const good of [PHONE, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x']) assert.ok(isPushAddress(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', null, `${PHONE}${'x'.repeat(1000)}`]) assert.ok(!isPushAddress(bad), String(bad));
  const push = createPush({ privateKey: newPushKey(), site: 'https://site.test', ask: () => assert.fail('asked') });
  assert.equal(await push('https://127.0.0.1/x'), false);
});

test('errors never contain the address of a phone', async () => {
  for (const ask of [async () => { throw new Error(PHONE); }, async () => new globalThis.Response(null, { status: 500 })]) {
    await assert.rejects(createPush({ privateKey: newPushKey(), site: 'https://site.test', ask })(PHONE), (error) => !error.message.includes('FAKE'));
  }
});

function setUp(t, { offer = {}, push = async () => true, alertPhone = '+91 00000 00123' } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const call = { id: 'job', status: 'TO_PATIENT', type: 'accident', place: { address: 'ZZFAKE House' }, offer: { ambulanceId: 'a1', at: 100, ...offer } };
  const world = { emergencies: [call] };
  const log = [];
  const phones = [PHONE, `${PHONE}-old`];
  const alerts = createCrewAlerts({
    getWorld: () => world, ambulanceOf: () => ({ code: 'AMB-1', alertPhone }), onError: (text) => log.push(text),
    subscriptions: { listFor: async () => phones.map((endpoint) => ({ endpoint })), remove: async (endpoint) => { phones.splice(phones.indexOf(endpoint), 1); } },
    push: async (endpoint) => { log.push(`push ${endpoint.slice(-6)}`); return push(endpoint); },
    sms: createSms('fake', { log: (text) => log.push(text) }),
  });
  return { alerts, call, world, log, phones, pass: async (ms) => { t.mock.timers.tick(ms); await settle(); await settle(); } };
}

test('push at once and again, an SMS in between, and nothing about the patient', async (t) => {
  const { alerts, call, log, pass } = setUp(t);
  alerts.look(call);
  alerts.look({ ...call, severity: 1 }); // another change of the same call
  await pass(0);
  assert.deepEqual(log, ['push FAKE-1', 'push -1-old']);
  await pass(10_000);
  assert.match(log[2], /^FAKE SMS, nobody gets it\. To \*+123: GoldenHour: new call for AMB-1/);
  await pass(5000);
  assert.equal(log.length, 5);
  assert.doesNotMatch(log.join(), /ZZFAKE|accident|00000/);
});

test('after the answer nobody is disturbed any more', async (t) => {
  const { alerts, call, world, log, pass } = setUp(t);
  alerts.look(call);
  await pass(0);
  world.emergencies = [{ ...call, offer: { ...call.offer, acceptedAt: 101 } }];
  await pass(20_000);
  assert.equal(log.length, 2);
});

test('a phone that does not want messages is forgotten, and one that fails does not stop the others', async (t) => {
  const { alerts, call, log, phones, pass } = setUp(t, { push: async (endpoint) => { if (endpoint === PHONE) throw new Error('down'); return false; } });
  alerts.look(call);
  await pass(0);
  assert.deepEqual(phones, [PHONE]);
  assert.ok(log.includes('Could not tell a crew by push: down'));
});

test('the settings are checked at the start', () => {
  const env = { MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(40), FLEET_MODE: 'real', ALLOWED_ORIGINS: 'http://localhost:5173,https://site.test' };
  const key = newPushKey();
  assert.ok(isPushKey(key));
  assert.deepEqual(readConfig({ ...env, PUSH_PRIVATE_KEY: key }).push, { privateKey: key, site: 'https://site.test' });
  assert.deepEqual([readConfig(env).push, readConfig(env).smsProvider, readConfig(env).standby], [null, null, false]);
  for (const [bad, text] of [[{ PUSH_PRIVATE_KEY: 'short' }, /PUSH_PRIVATE_KEY/], [{ PUSH_PRIVATE_KEY: key, ALLOWED_ORIGINS: '' }, /https/], [{ SMS_PROVIDER: 'real' }, /SMS_PROVIDER/], [{ DISPATCH_PHONE: 'desk' }, /DISPATCH_PHONE/], [{ STANDBY: 'on', FLEET_MODE: 'simulation' }, /STANDBY/]]) assert.throws(() => readConfig({ ...env, ...bad }), text);
});
