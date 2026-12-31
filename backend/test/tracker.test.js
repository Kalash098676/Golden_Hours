// GPS trackers in vehicles, played by a FAKE one. No real device was ever tried.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';
import { pointsAlong, traccarMessage } from '../scripts/fakeTracker.js';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { atRealTime, createWorld } from '../src/core/engine.js';
import { startingFleet } from '../src/core/restore.js';
import { readTrackerMessage } from '../src/core/trackerReading.js';
import { createApp } from '../src/http/app.js';
import { createRealClock } from '../src/sim/realClock.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { createTrackers } from '../src/sim/trackers.js';
import { memoryNamed, squareGraph } from './helpers.js';

const graph = squareGraph();
const SECRET = 'fake-secret-for-tests-'.padEnd(40, 'x');
const NOW = Date.parse('2026-12-31T04:30:00Z');
const hospital = { id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const tokens = createTokens('x'.repeat(40));
const [PATIENT, HOSPITAL] = [[0.001, 0.001], [0.001, 0]]; // c and d
let server;
afterEach(() => { server?.close(); server?.closeAllConnections(); });

async function start(t, { fleet = [{ id: 'a1', code: 'AMB-1', homeNodeId: 'a', hospitalId: 'h', duty: 'NEW', mode: null }, { id: 'a2', code: 'AMB-2', homeNodeId: 'b', hospitalId: null, duty: 'NEW', mode: null }], ...options } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const ambulances = memoryNamed('code', fleet);
  let steady = 0;
  const runner = createSimRunner({
    graph, realOnly: true, clock: createRealClock({ wall: Date.now, steady: () => steady }), onState() {}, onEvents() {}, onError: assert.fail,
    world: atRealTime(createWorld(graph, { ambulances: startingFleet(fleet, true), hospitals: [hospital] }), NOW / 1000).world,
  });
  const trackers = createTrackers({ graph, runner, ambulances });
  trackers.load(fleet);
  let lastId = 0;
  server = createServer(createApp({
    graph, runner, tokens, trackers, ambulances, trackerSecret: SECRET, realOnly: true, allowedOrigins: [], pingDb: async () => {},
    hospitals: memoryNamed('name', [hospital]), emergencies: { newId: () => (++lastId).toString(16).padStart(24, '0'), findByRequestKey: async () => null }, ...options,
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const post = async (path, body, token, method = 'POST') => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const as = (role, more) => tokens.sign({ id: role, username: role, role, ...more });
  return {
    ambulances, trackers, post, as,
    ambulance: (id = 'a1') => runner.getWorld().ambulances.find((item) => item.id === id),
    call: () => runner.getWorld().emergencies[0],
    pass(seconds) { t.mock.timers.tick(seconds * 1000); steady += seconds * 1000; runner.step(100); },
    pair: (trackerId = 'FAKE-1', id = 'a1') => post(`/ambulances/${id}/tracker`, { trackerId }, as('admin')),
    duty: (onDuty = true, token = as('dispatcher')) => post('/ambulances/a1/duty', { onDuty }, token),
    async send(position, more) { return (await post('/tracker/positions', traccarMessage({ trackerId: 'FAKE-1', position, at: Date.now(), ...more }), SECRET)).body.ignored; },
  };
}

test('a whole trip with a fake tracker every 10 seconds, and nobody touches a phone', async (t) => {
  const city = await start(t);
  assert.equal(await city.send([0, 0]), 'UNKNOWN_TRACKER');
  assert.equal((await city.post('/trackers', null, city.as('admin'), 'GET')).body.trackers[0].trackerId, 'FAKE-1', 'an admin sees it and can choose it');
  assert.equal((await city.pair()).status, 204);
  assert.equal(await city.send([0, 0]), null);
  assert.equal((await city.duty()).status, 204);
  assert.deepEqual([city.ambulances.list[0].trackerId, city.ambulances.list[0].duty, city.ambulances.list[0].mode], ['FAKE-1', 'ON', 'GPS'], 'saved for a restart');
  const { status } = await city.post('/emergencies', { type: 'other', severity: 1, position: PATIENT, requestKey: 'k'.repeat(20) }, city.as('dispatcher'));
  assert.equal(status, 201);
  city.pass(1);
  assert.equal(city.call().ambulanceId, 'a1');
  const seen = new Set();
  const drive = async (line, stay) => {
    for (const position of [...pointsAlong(line, 80), ...Array(stay).fill(line.at(-1))]) {
      city.pass(10);
      assert.equal(await city.send(position), null);
      city.trackers.checkSilent();
      if (city.call()) seen.add(city.call().status);
    }
  };
  await drive([[0, 0], [0, 0.001], PATIENT], 3);
  assert.equal(city.call().status, 'ON_SCENE');
  await drive([PATIENT, HOSPITAL], 6); // each step needs three places, so about 30 seconds
  city.pass(1);
  assert.equal(city.call(), undefined, 'the trip is done');
  assert.deepEqual([...seen].sort(), ['ON_SCENE', 'TO_HOSPITAL', 'TO_PATIENT']);
});

test('only the secret of the trackers opens this door, and it opens no other', async (t) => {
  const city = await start(t);
  const message = traccarMessage({ trackerId: 'FAKE-1', position: [0, 0], at: NOW });
  for (const token of [undefined, 'wrong', city.as('admin')]) assert.equal((await city.post('/tracker/positions', message, token)).status, 401);
  assert.equal((await city.post('/ambulances', null, SECRET, 'GET')).status, 401);
  const statuses = [];
  for (let i = 0; i < 35; i++) statuses.push((await city.post('/tracker/positions', message, `guess${i}`)).status);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await city.post('/tracker/positions', message, SECRET)).status, 200, 'guesses do not lock out the real one');
  for (const wrong of [{}, { device: { uniqueId: 'FAKE-1' } }, { ...message, device: { uniqueId: '<b>' } }, { ...message, position: { ...message.position, latitude: 'x' } }, { ...message, position: { ...message.position, fixTime: 'soon' } }]) {
    assert.equal((await city.post('/tracker/positions', wrong, SECRET)).status, 400);
  }
});

test('without a secret, or in the demo, there are no trackers', async (t) => {
  const city = await start(t, { trackerSecret: null });
  assert.equal((await city.post('/tracker/positions', {}, 'null')).status, 404);
  const env = { MONGODB_URI: 'mongodb://127.0.0.1', JWT_SECRET: 'x'.repeat(32) };
  assert.throws(() => readConfig({ ...env, TRACKER_SECRET: SECRET }), /FLEET_MODE=real/);
  assert.throws(() => readConfig({ ...env, FLEET_MODE: 'real', TRACKER_SECRET: 'short' }), /32/);
  assert.equal(readConfig({ ...env, FLEET_MODE: 'real', TRACKER_SECRET: SECRET }).trackerSecret, SECRET);
});

test('bad, old, doubled and swapped messages move nothing', async (t) => {
  const city = await start(t);
  await city.pair();
  await city.send([0, 0]);
  city.pass(10);
  assert.equal(await city.send([0, 0.0005], { valid: false }), 'NO_FIX');
  assert.equal(await city.send([0, 0.0005], { outdated: true }), 'NO_FIX');
  assert.equal(await city.send([0, 0.0005], { at: Date.now() - 60_000 }), 'OLD', 'stored during a gap');
  assert.equal(await city.send([0, 0.0005], { at: Date.now() + 60_000 }), 'CLOCK');
  assert.equal(await city.send([0, 0.0005], { hdop: 30 }), 'INACCURATE');
  assert.deepEqual(city.ambulance().position, [0, 0]);
  assert.equal(await city.send([0, 0.0005]), null);
  assert.equal(await city.send([0, 0.0005]), 'OUT_OF_ORDER', 'sent twice');
  assert.equal(await city.send([0, 0], { at: Date.now() - 5000 }), 'OUT_OF_ORDER');
  assert.deepEqual(city.ambulance().position, [0, 0.0005]);
});

test('a tracker that does not say how exact it is never counts as exact', () => {
  const accuracy = (more) => readTrackerMessage(traccarMessage({ trackerId: 'FAKE-1', position: [0, 0], at: NOW, ...more }), NOW).quality.accuracy;
  assert.ok(accuracy({ hdop: 0 }) > 50, 'too rough to finish a step');
  assert.equal(accuracy({ hdop: 2 }), 10);
  assert.equal(accuracy({ accuracy: 7 }), 7);
});

test('a parked vehicle may be silent for some minutes, a driving one may not', async (t) => {
  const city = await start(t);
  await city.pair();
  const silentFor = (seconds) => { city.pass(seconds); city.trackers.checkSilent(); return city.ambulance().fresh; };
  await city.send([0, 0]);
  assert.equal(silentFor(29), true);
  assert.equal(silentFor(5), false);
  await city.send([0, 0], { ignition: false });
  assert.equal(silentFor(600), true);
  assert.equal(silentFor(400), false);
  // A parked one that gets a call has a minute to start the engine.
  await city.send([0, 0], { ignition: false });
  await city.duty();
  assert.equal(silentFor(300), true);
  await city.post('/emergencies', { type: 'other', severity: 1, position: PATIENT, requestKey: 'k'.repeat(20) }, city.as('dispatcher'));
  city.pass(1);
  assert.equal(city.call().ambulanceId, 'a1');
  assert.equal(silentFor(50), true);
  assert.equal(silentFor(20), false, 'its place is not trusted any more');
});

test('one tracker for one ambulance, not during a trip, and not beside a phone', async (t) => {
  const city = await start(t);
  await city.pair();
  assert.equal((await city.pair('FAKE-1', 'a2')).status, 409);
  await city.send([0, 0]);
  await city.duty();
  const driver = city.as('driver', { ambulanceId: 'a1' });
  const phone = await city.post('/driver/location', { mode: 'GPS', position: [0, 0], accuracy: 5, sequence: 1, capturedAt: NOW, sentAt: NOW }, driver);
  assert.deepEqual([phone.status, (await city.post('/driver/location/stop', {}, driver)).status], [409, 409]);
  await city.post('/emergencies', { type: 'other', severity: 1, position: PATIENT, requestKey: 'k'.repeat(20) }, city.as('dispatcher'));
  city.pass(1);
  assert.equal((await city.pair(null)).status, 409);
  assert.equal((await city.pair('<b>x</b>')).status, 400);
});

test('taking a tracker away or retiring the ambulance ends its places', async (t) => {
  const city = await start(t);
  await city.pair();
  await city.send([0, 0]);
  assert.equal((await city.pair(null)).status, 204);
  assert.deepEqual([city.ambulance().duty, city.ambulance().mode, city.ambulances.list[0].trackerId], ['NEW', null, null]);
  assert.equal(await city.send([0, 0]), 'UNKNOWN_TRACKER');
  await city.pair();
  await city.post('/ambulances/a1', null, city.as('admin'), 'DELETE');
  assert.equal(await city.send([0, 0]), 'UNKNOWN_TRACKER');
  assert.equal((await city.pair('FAKE-1', 'a2')).status, 204, 'the device can move to another vehicle');
});

test('duty needs a tracker with a place, and a dispatcher of that hospital', async (t) => {
  const city = await start(t);
  assert.equal((await city.duty()).status, 409);
  await city.pair();
  assert.equal((await city.duty()).status, 409, 'no place yet');
  await city.send([0, 0]);
  assert.equal((await city.duty(true, city.as('dispatcher', { hospitalId: 'other' }))).status, 404);
  assert.equal((await city.duty(true, city.as('dispatcher', { hospitalId: 'h' }))).status, 204);
  assert.equal((await city.duty()).status, 204);
  assert.equal((await city.duty(false)).status, 204);
});

test('after a restart the pair is known, and the next place counts', async (t) => {
  const city = await start(t, { fleet: [{ id: 'a1', code: 'AMB-1', homeNodeId: 'a', hospitalId: 'h', duty: 'ON', mode: 'GPS', trackerId: 'FAKE-1' }] });
  assert.equal(city.ambulance().fresh, false);
  assert.equal(await city.send([0, 0.0005]), null);
  assert.deepEqual([city.ambulance().fresh, city.ambulance().duty], [true, 'ON']);
});
