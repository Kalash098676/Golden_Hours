// One wrong reading of a phone must never move a trip on.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { confirmAmbulance, loseLocation, setDuty, startGps } from '../src/core/duty.js';
import { createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { finishStep } from '../src/core/gps.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const [START, PATIENT, HOSPITAL] = [[0, 0], [0.001, 0.001], [0.001, 0]]; // a, c and d

/** A phone on the way to a patient at c. send() gives one reading and lets a second pass. */
function trip({ position = [0, 0.0002] } = {}) {
  let world = confirmAmbulance(createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] }), 'amb').world;
  let [sequence, capturedAt] = [0, 1_800_000_000_000];
  const next = (changes) => ({ accuracy: 8, ageSeconds: 0, sequence: ++sequence, capturedAt: capturedAt += 2000, ...changes });
  world = setDuty(startGps(graph, world, 'amb', position, next()).world, 'amb', true).world;
  world = createEmergency(graph, world, { id: 'job', type: 'other', severity: 1, nodeId: 'c' }).world;
  const run = (seconds = 1) => { for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world)); };
  run();
  return {
    run,
    send(place, changes) {
      const result = moveByGps(graph, world, 'amb', place, next(changes));
      world = result.world;
      run();
      return result.ignored ?? null;
    },
    status: () => world.emergencies[0]?.status ?? 'COMPLETED',
    position: () => world.ambulances[0].position,
    change(make) { ({ world } = make(world)); run(); },
  };
}

test('the three wrong readings that once completed a trip change nothing', () => {
  const phone = trip();
  phone.send(PATIENT);
  phone.send([0.001, 0.0003]);
  phone.send(HOSPITAL);
  phone.run(10);
  assert.equal(phone.status(), 'TO_PATIENT');
});

test('a trip goes on after three good readings in a row, and not before', () => {
  const phone = trip();
  phone.send([0, 0.0009]);
  phone.send([0.0005, 0.001]);
  phone.send(PATIENT);
  phone.send(PATIENT);
  assert.equal(phone.status(), 'TO_PATIENT');
  phone.send(PATIENT);
  assert.equal(phone.status(), 'ON_SCENE');
  for (const lon of [0.0004, 0.00035]) phone.send([0.001, lon]);
  phone.send([0.001, 0.0008]); // back near the patient: the count starts again
  for (const lon of [0.0004, 0.0003]) phone.send([0.001, lon]);
  assert.equal(phone.status(), 'ON_SCENE');
  phone.send([0.001, 0.0002]);
  assert.equal(phone.status(), 'TO_HOSPITAL');
  for (let i = 0; i < 2; i++) phone.send(HOSPITAL);
  assert.equal(phone.status(), 'TO_HOSPITAL', 'readings before the departure do not count for the arrival');
  phone.send(HOSPITAL);
  assert.equal(phone.status(), 'COMPLETED');
});

test('the same reading sent again keeps the phone alive but does not count twice', () => {
  const phone = trip({ position: [0.0008, 0.001] });
  const capturedAt = 1_800_000_100_000;
  for (let i = 0; i < 5; i++) assert.equal(phone.send(PATIENT, { capturedAt, ageSeconds: i * 2 }), null);
  assert.equal(phone.status(), 'TO_PATIENT');
});

test('bad readings are ignored and say why', () => {
  const phone = trip();
  const before = phone.position();
  assert.equal(phone.send([0, 0.0004], { accuracy: 400 }), 'INACCURATE');
  assert.equal(phone.send([0, 0.0004], { ageSeconds: 40 }), 'OLD');
  assert.equal(phone.send([0, 0.0004], { sequence: 1 }), 'OUT_OF_ORDER');
  assert.equal(phone.send([0, 0.0004], { capturedAt: 1_700_000_000_000 }), 'OUT_OF_ORDER');
  assert.equal(phone.send([0.05, 0.05]), 'JUMP');
  assert.deepEqual(phone.position(), before);
  assert.equal(phone.send([0, 0.0004]), null);
});

test('a rough reading moves the ambulance on the map, but does not count as an arrival', () => {
  const phone = trip({ position: [0.0008, 0.001] });
  for (let i = 0; i < 5; i++) assert.equal(phone.send(PATIENT, { accuracy: 80 }), null);
  assert.deepEqual([phone.position(), phone.status()], [PATIENT, 'TO_PATIENT']);
});

test('if the first place was the wrong one, three readings that agree correct it', () => {
  const phone = trip({ position: [0.05, 0.05] });
  assert.deepEqual([phone.send(START), phone.send([0, 0.0001])], ['JUMP', 'JUMP']);
  assert.equal(phone.send([0, 0.0002]), null);
  assert.deepEqual(phone.position(), [0, 0.0002]);
  const shaking = trip();
  for (const place of [[0.05, 0.05], [0.09, 0.01], [0.02, 0.07], [0.05, 0.01]]) assert.equal(shaking.send(place), 'JUMP');
});

test('after a gap the count starts again, and a new page may start with lower numbers', () => {
  const phone = trip({ position: [0.0008, 0.001] });
  for (let i = 0; i < 2; i++) phone.send(PATIENT);
  phone.change((world) => loseLocation(world, 'amb'));
  assert.equal(phone.send(PATIENT, { sequence: 1 }), null);
  assert.equal(phone.status(), 'TO_PATIENT');
});

test('the button of the driver works without waiting for readings', () => {
  const phone = trip({ position: [0.0008, 0.001] });
  phone.change((world) => finishStep(graph, world, { ambulanceId: 'amb', status: 'TO_PATIENT' }));
  assert.equal(phone.status(), 'ON_SCENE');
});

test('over HTTP a real phone has to send the quality of its reading, and learns when it was ignored', async (t) => {
  const start = async (realOnly) => {
    const runner = createSimRunner({
      graph, realOnly, world: createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a', duty: 'OFF', mode: null }], hospitals: [hospital] }), onState() {}, onEvents() {}, onError: assert.fail,
    });
    const tokens = createTokens('x'.repeat(40));
    const server = createServer(createApp({ graph, runner, tokens, realOnly, allowedOrigins: [], pingDb: async () => {}, ambulances: { update: async () => {} } }));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => { server.close(); server.closeAllConnections(); });
    return async (body) => {
      const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/driver/location`, {
        method: 'POST', body: JSON.stringify({ mode: 'GPS', position: [0, 0], ...body }),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'd', username: 'd', role: 'driver', ambulanceId: 'amb' })}` },
      });
      return [answer.status, answer.status === 200 ? (await answer.json()).ignored : null];
    };
  };
  const now = Date.now();
  const good = { accuracy: 10, sequence: 1, capturedAt: now, sentAt: now };
  const real = await start(true);
  for (const missing of Object.keys(good)) assert.equal((await real({ ...good, [missing]: undefined }))[0], 400, missing);
  for (const wrong of [{ accuracy: -1 }, { accuracy: '5' }, { sequence: 1.5 }, { capturedAt: 'now' }, { sentAt: null }]) assert.equal((await real({ ...good, ...wrong }))[0], 400);
  assert.deepEqual(await real({ ...good, accuracy: 900 }), [200, 'INACCURATE']);
  assert.deepEqual(await real(good), [204, null]);
  assert.deepEqual(await real({ ...good, sequence: 2, capturedAt: now - 60_000 }), [200, 'OLD'], 'old by the clock of the phone itself');
  assert.deepEqual(await real(good), [200, 'OUT_OF_ORDER']);
  const simulation = await start(false);
  assert.deepEqual(await simulation({}), [204, null], 'a page from before this change still works in the simulation');
});
