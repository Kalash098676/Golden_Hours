// A patient books an ambulance with the public link of a hospital, and follows it with a private one.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { distanceMeters } from '../src/core/geo.js';
import { DELHI, MUMBAI } from './fakeOsm.js';
import { addArea, startServer, until } from './multiServer.js';

const NO = { unconscious: false, notBreathing: false, chestPain: false, heavyBleeding: false };
const PHONE = '+91 98765 43210';
const PIN = [DELHI[0] - 0.0052, DELHI[1] + 0.0003];

async function start(t, options, areaOptions) {
  const server = await startServer(options);
  t.after(() => server.stop());
  const delhi = await addArea(server, { name: 'Delhi Care', ...areaOptions });
  const { body: { code } } = await server.send('POST', '/hospital/booking', { token: delhi.tokens.hospital, body: {} });
  const post = (path, body) => server.send('POST', `/booking${path}`, { body });
  const book = (more) => post('', { code, position: PIN, phone: PHONE, type: 'accident', answers: NO, requestKey: randomBytes(12).toString('hex'), ...more });
  const world = () => server.manager.get(delhi.id).runner.getWorld();
  return { server, delhi, code, post, book, world, track: (private_) => post('/track', { code: private_ }) };
}

test('the link opens the page of its hospital, also when its area is asleep', async (t) => {
  let clock = Date.now();
  const { server, delhi, code, post } = await start(t, { manager: { now: () => clock } });
  clock += 11 * 60_000;
  await until(async () => { await server.manager.closeIdle(); return !server.manager.get(delhi.id); });
  const { body } = await post('/open', { code });
  assert.deepEqual([body.hospitalName, body.centre, body.radiusKm, body.types], ['Delhi Care', DELHI, 1, ['cardiac', 'accident', 'other']]);
  assert.ok(!JSON.stringify(body).includes(delhi.hospital.id));
  assert.equal((await post('/open', { code: 'x'.repeat(20) })).status, 404);
  assert.equal((await post('/open', { code: { $ne: null } })).status, 404);
  const { body: { code: next } } = await server.send('POST', '/hospital/booking', { token: delhi.tokens.hospital, body: {} });
  assert.notEqual(next, code);
  assert.equal((await post('/open', { code })).status, 404, 'the old link has ended');
});

test('a booking sends the closest free ambulance by road time, and the private link follows it to the end', async (t) => {
  const { server, delhi, book, track, world } = await start(t, { config: { simSpeed: 4 } });
  const { status, body: { code: link } } = await book();
  assert.equal(status, 201);
  await until(() => world().emergencies[0]?.ambulanceId);
  const [call] = world().emergencies;
  assert.equal(call.severity, 2, 'every answer was no');
  assert.equal(call.ambulanceId, delhi.ambulances[0].id, 'AMB-1 waits closer than AMB-2');
  const { body: view } = await track(link);
  assert.deepEqual([view.status, view.patient, view.hospitalName, view.ambulance.code, view.ambulance.source], ['TO_PATIENT', PIN, 'Delhi Care', 'AMB-1', 'SIMULATOR']);
  assert.ok(view.ambulance.metersLeft >= distanceMeters(view.ambulance.position, call.position) - 30, 'along the road, so never shorter than a straight line');
  assert.ok(view.ambulance.etaSeconds > 0 && view.toHospital.meters > 0 && view.ambulance.route.length > 1);
  await until(async () => (await track(link)).body.ambulance.metersLeft < view.ambulance.metersLeft, 'the way gets shorter');

  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  await server.send('PATCH', '/simulation', { token: admin, area: delhi.id, body: { speed: 10 } });
  const ended = await until(async () => { const answer = await track(link); return answer.status !== 200 && answer; }, 'the arrival');
  assert.deepEqual([ended.status, ended.body.error.code], [410, 'TRIP_ENDED']);
});

test('any yes makes the patient critical', async (t) => {
  const { book, world } = await start(t);
  const questions = Object.keys(NO);
  for (const [i, question] of questions.entries()) {
    assert.equal((await book({ answers: { ...NO, [question]: true }, phone: `98765 0000${i}`.padEnd(11, '0') })).status, 201);
    assert.equal(world().emergencies.at(-1).severity, 1, question);
    assert.deepEqual(world().emergencies.at(-1).booking.answers, [question]);
  }
});

test('a place outside the area is refused and shows 112 and 108', async (t) => {
  const { book, world } = await start(t);
  const corner = [DELHI[0] + 0.0085, DELHI[1] + 0.0095]; // inside the box, outside the circle
  for (const position of [MUMBAI, corner]) {
    const { status, body: { error } } = await book({ position });
    assert.deepEqual([status, error.code], [400, 'OUTSIDE_AREA']);
    assert.match(error.message, /112 or 108/);
  }
  assert.equal(world().emergencies.length, 0);
});

test('wrong input is refused', async (t) => {
  const { book, world } = await start(t);
  for (const change of [
    { phone: '12345' }, { phone: 'abc' }, { phone: undefined }, { phone: { $gt: '' } }, { type: 'magic' }, { answers: {} }, { answers: { ...NO, chestPain: 'yes' } }, { answers: null },
    { position: 'here' }, { requestKey: 'short' }, { severity: 3 }, { areaId: 'indiranagar' },
  ]) assert.equal((await book(change)).status, 400, JSON.stringify(change));
  assert.equal((await book({ type: 'stroke' })).body.error.code, 'NO_BED', 'this hospital has no stroke unit');
  assert.equal(world().emergencies.length, 0);
});

test('two presses of the button are one call, and one visitor cannot flood a hospital', async (t) => {
  const { book, world } = await start(t, { app: { bookingLimit: { max: 2, windowMs: 60_000 } } });
  const requestKey = 'the same press of the'.replaceAll(' ', '-');
  const answers = await Promise.all([1, 2, 3].map(() => book({ requestKey })));
  assert.equal(new Set(answers.map(({ body }) => body.code)).size, 1);
  assert.equal(world().emergencies.length, 1);
  assert.equal((await book()).body.error.code, 'ALREADY_BOOKED', 'the same phone number');
  assert.equal((await book({ phone: '9000000001' })).status, 201);
  const { status, body } = await book({ phone: '9000000002' });
  assert.deepEqual([status, body.error.code], [429, 'TOO_MANY']);
  assert.match(body.error.message, /112 or 108/);
});

test('if no ambulance is free, the page says so and the call keeps waiting for the next one', async (t) => {
  const { server, delhi, book, track, world } = await start(t, {}, { ambulanceCount: 1 });
  await book({ phone: '9000000001' });
  await until(() => world().emergencies[0]?.ambulanceId);
  const { body: { code: link } } = await book({ phone: '9000000002' });
  await until(async () => (await track(link)).body.noneFree);
  const { body } = await track(link);
  assert.deepEqual([body.status, body.ambulance], ['WAITING', null]);
  const { status } = await server.send('POST', `/emergencies/${world().emergencies[0].id}/cancel`, { token: delhi.tokens.dispatcher, body: { reason: 'false_alarm' } });
  assert.ok(status < 300, `${status}`);
  await until(async () => (await track(link)).body.status === 'TO_PATIENT', 'the freed ambulance');
});

test('the phone number reaches the crew, and staff only when they ask. Nothing of it stays after the trip', async (t) => {
  const { server, delhi, book, world } = await start(t);
  const lines = [];
  for (const name of ['log', 'info', 'warn', 'error']) { const old = console[name]; console[name] = (...args) => { lines.push(args.join(' ')); }; t.after(() => { console[name] = old; }); }
  const pages = { dispatcher: await server.listen(delhi.tokens.dispatcher), driver: await server.listen(delhi.tokens.driver) };
  await book({ answers: { ...NO, heavyBleeding: true } });
  const call = await until(() => world().emergencies[0]?.ambulanceId && world().emergencies[0]);
  const digits = '+919876543210';
  const has = (value) => JSON.stringify(value).includes(digits);
  await until(() => has(pages.driver.seen), 'the crew');
  const shown = pages.driver.of('emergency.updated').at(-1).payload.booking;
  assert.deepEqual(shown, { phone: digits, answers: ['heavyBleeding'] });
  await until(() => pages.dispatcher.of('emergency.updated').length > 0);
  assert.ok(!has(pages.dispatcher.seen) && !JSON.stringify(pages.dispatcher.seen).includes(`${PIN[0]}`));
  const late = await server.listen(delhi.tokens.dispatcher);
  await until(() => late.of('snapshot').length > 0);
  assert.ok(!has(late.seen));
  const token = delhi.tokens.dispatcher;
  assert.ok(!has((await server.send('GET', '/emergencies', { token })).body));
  assert.ok(!has((await server.send('GET', '/hospital/map', { token: delhi.tokens.hospital })).body));
  const { body: asked } = await server.send('GET', `/emergencies/${call.id}/patient`, { token });
  assert.deepEqual([asked.phone, asked.pin], [digits, PIN]);
  const { log, emergencies, liveState } = server.repos.of(delhi.id);
  await until(() => log.list.some(({ action }) => action === 'patient.view'), 'the look is written down');
  assert.ok(!has(log.list));

  await until(() => emergencies.calls.get(call.id)?.booking, 'saved for a restart');
  await server.send('POST', `/emergencies/${call.id}/cancel`, { token, body: { reason: 'false_alarm' } });
  await until(() => emergencies.calls.get(call.id).status === 'CANCELLED');
  const saved = emergencies.calls.get(call.id);
  assert.deepEqual([saved.booking, saved.pin, saved.nodeId, saved.wasBooked], [null, null, null, true]);
  await until(async () => !has(await liveState.claim()), 'the live state forgets it too');
  assert.ok(!has((await server.send('GET', `/emergencies/${call.id}`, { token })).body));
  assert.ok(!has(lines) && !has(server.problems));
});

test('the link of one trip shows nothing of another one, and a booking goes on after a restart', async (t) => {
  const first = await start(t);
  const { body: { code: link } } = await first.book();
  const { body: { code: other } } = await first.book({ phone: '9000000001', position: [DELHI[0] + 0.006, DELHI[1]] });
  await until(() => first.world().emergencies.every(({ ambulanceId }) => ambulanceId));
  const [a, b] = await Promise.all([link, other].map(async (code) => (await first.track(code)).body));
  assert.notEqual(a.ambulance.code, b.ambulance.code);
  assert.ok(!JSON.stringify(a).includes(b.ambulance.code) && !JSON.stringify(a).includes('9000000001'));
  await first.server.stop();
  const second = await startServer({ kept: first.server.kept });
  t.after(() => second.stop());
  assert.equal((await second.send('POST', '/booking/track', { body: { code: link } })).body.ambulance.code, a.ambulance.code);
});

test('with real ambulances there is no booking page', async (t) => {
  const { code, post, book } = await start(t, { app: { bookings: null } });
  assert.equal((await post('/open', { code })).status, 404);
  assert.equal((await book()).status, 404);
  assert.equal((await post('/track', { code })).status, 404);
});
