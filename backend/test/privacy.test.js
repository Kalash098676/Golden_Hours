// The place of a patient: shown only to who needs it, every look is written down, and it is deleted after a time.
// The patient here is made up. The word below is looked for everywhere it must not be.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { createEmergency, createWorld, atRealTime, tick } from '../src/core/engine.js';
import { withoutPatient } from '../src/core/patientData.js';
import { tripReport } from '../src/core/tripReport.js';
import { createEmergencyRepository } from '../src/db/repositories/emergencies.js';
import { createApp } from '../src/http/app.js';
import { findProblems } from '../src/monitor.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { eventMessage, snapshotMessage } from '../src/ws/messages.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const MARK = 'ZZFAKEPATIENT';
const PIN = [0.001, 0.00325]; // 250 m from the crossing
const ID = 'a'.repeat(24);
const PLACE = { address: `${MARK} House 1`, access: `ring at ${MARK}` };
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const staff = { id: 'u', username: 'staff', role: 'dispatcher' };
const isHidden = (value) => !JSON.stringify(value).includes(MARK) && !JSON.stringify(value).includes(String(PIN[1]));

function city() {
  const ambulances = [{ id: 'amb', code: 'AMB-1', nodeId: 'a', hospitalId: 'h1', duty: 'ON', mode: 'GPS' }];
  return stayAt(graph, atRealTime(createWorld(graph, { ambulances, hospitals: [hospital] }), NOW).world, 'amb', [0, 0]);
}
const withCall = (world = city()) => tick(graph, createEmergency(graph, world, { id: ID, type: 'other', severity: 1, nodeId: 'c', pin: PIN, place: PLACE }).world).world;

async function serve(t, { world = city(), stored = [] } = {}) {
  const audited = [];
  const erased = [];
  const runner = createSimRunner({ graph, world, realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {},
    emergencies: {
      newId: () => ID, findByRequestKey: async () => null, listRecent: async () => stored, findById: async (id) => stored.find((call) => call.id === id) ?? null,
      erasePatient: async (id) => { erased.push(id); return stored.some((call) => call.id === id); },
    },
    audit: { record: (entry) => audited.push(entry), list: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (method, path, body, user = staff) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign(user)}` },
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { runner, send, audited, erased };
}

test('staff see that there is a place, not the place itself. The driver of the call sees it', () => {
  const world = withCall();
  const update = eventMessage(graph, { type: 'EMERGENCY_UPDATED', emergency: world.emergencies[0] });
  for (const user of [staff, { ...staff, role: 'admin' }, { ...staff, hospitalId: 'h1' }]) {
    for (const message of [update, snapshotMessage(graph, world, {})]) {
      const seen = visibleTo(user, message, () => 'h1');
      assert.ok(isHidden(seen), message.type);
      assert.equal((seen.payload.emergencies?.[0] ?? seen.payload).hasPatientPlace, true);
    }
  }
  assert.deepEqual(visibleTo({ role: 'driver', ambulanceId: 'amb' }, update).payload.place, PLACE);
  const simulated = { type: 'emergency.updated', payload: { id: 'x', pin: PIN } };
  assert.equal(visibleTo(staff, simulated), simulated, 'made-up patients as before');
});

test('looking at the place is possible, and is written down without the place', async (t) => {
  const { send, audited } = await serve(t, { world: withCall(), stored: [{ id: 'b'.repeat(24), realTime: true, status: 'COMPLETED', place: PLACE, pin: PIN, pinMeters: 250 }] });
  for (const path of ['/emergencies', `/emergencies/${'b'.repeat(24)}`]) assert.ok(isHidden((await send('GET', path)).body), path);
  assert.deepEqual(audited, []);
  for (const id of [ID, 'b'.repeat(24)]) {
    const { status, body } = await send('GET', `/emergencies/${id}/patient`);
    assert.deepEqual([status, body], [200, { place: PLACE, pin: PIN, pinMeters: 250 }]);
  }
  assert.deepEqual(audited.map(({ by, action, target }) => [by, action, target]), [['staff', 'patient.view', ID], ['staff', 'patient.view', 'b'.repeat(24)]]);
  assert.ok(isHidden(audited));
  assert.equal((await send('GET', `/emergencies/${'c'.repeat(24)}/patient`)).status, 404);
  assert.equal((await send('GET', `/emergencies/${ID}/patient`, null, { ...staff, role: 'hospital', hospitalId: 'h1' })).status, 403);
  assert.equal((await send('GET', `/emergencies/${ID}/patient`, null, { ...staff, hospitalId: 'h2' })).status, 404, 'not a call of that hospital');
});

test('a made-up patient appears in no log, alert or activity entry, also when things go wrong', async (t) => {
  const logged = [];
  for (const name of ['log', 'warn', 'error', 'info']) t.mock.method(console, name, (...parts) => logged.push(parts.map((part) => part?.stack ?? JSON.stringify(part)).join(' ')));
  const { send, runner, audited } = await serve(t);
  const call = { position: PIN, type: 'other', severity: 1, ...PLACE, requestKey: 'k'.repeat(20) };
  const { status, body } = await send('POST', '/emergencies', call);
  assert.equal(status, 201);
  assert.ok(isHidden(body), 'the answer does not repeat it');
  assert.equal((await send('POST', '/emergencies', call)).status, 200);
  assert.ok(isHidden((await send('POST', '/emergencies', { ...call, requestKey: 'l'.repeat(20) })).body), 'the warning about a call nearby');
  await send('POST', '/emergencies', { ...call, address: MARK.repeat(50) }); // too long
  await send('POST', `/emergencies/${ID}/cancel`, { reason: MARK });
  await send('POST', `/emergencies/${ID}/assign`, { from: MARK, to: MARK });
  runner.step(10);
  const problems = findProblems({ world: { ...runner.getWorld(), simTime: runner.getWorld().simTime + 5000 }, realOnly: true, databaseOk: false, savingLate: true, errors: 9 });
  assert.ok(problems.size > 0);
  assert.ok(isHidden([logged, audited, [...problems]]));
});

test('deleting leaves what reports need, and no exact place', () => {
  const call = { ...withCall().emergencies[0], status: 'COMPLETED' };
  const { set, unset } = withoutPatient({ ...call, routes: [{ edgeIds: ['ab', 'bc'], seconds: 60 }], position: [12.97345, 77.64123] }, new Date(5));
  assert.deepEqual(set, { position: [12.97, 77.64], routes: [{ edgeIds: [], seconds: 60 }], patientErasedAt: new Date(5) });
  assert.deepEqual(unset.toSorted(), ['nodeId', 'pin', 'pinMeters', 'place']);
  const trip = { type: 'other', severity: 1, status: 'CANCELLED', position: [0, 0], times: call.times, createdAt: new Date(5), realTime: true };
  const report = tripReport(graph, { trips: [trip, trip, trip], before: null, fleet: [], filter: {}, from: null, to: new Date(10), offsetMinutes: 330 });
  assert.deepEqual(report.hotspots, [], 'a rough place is no busy place');
});

/** Enough of a MongoDB collection for these two functions. */
function collectionOf(documents) {
  const matches = (doc, filter) => (!filter._id || String(doc._id) === String(filter._id)) && doc.realTime === filter.realTime && !filter.status.$nin.includes(doc.status)
    && (!filter.createdAt || doc.createdAt < filter.createdAt.$lt) && (!filter.patientErasedAt || !doc.patientErasedAt);
  return {
    find: (filter) => ({ limit: () => ({ toArray: async () => documents.filter((doc) => matches(doc, filter)) }) }),
    findOne: async (filter) => documents.find((doc) => matches(doc, filter)) ?? null,
    async bulkWrite(list) {
      for (const { updateOne: { filter, update } } of list) {
        const doc = documents.find(({ _id }) => _id === filter._id);
        Object.assign(doc, update.$set);
        for (const field of Object.keys(update.$unset)) delete doc[field];
      }
    },
  };
}

test('only closed real calls that are old enough lose their place, and simulated ones never', async () => {
  const old = new Date(1000);
  const make = (name, more) => ({ _id: name, realTime: true, status: 'COMPLETED', createdAt: old, place: PLACE, pin: PIN, nodeId: 'c', position: [0, 0], routes: [], ...more });
  const documents = [make('old'), make('cancelled', { status: 'CANCELLED' }), make('lost', { status: 'INTERRUPTED' }), make('new', { createdAt: new Date(9000) }), make('open', { status: 'TO_PATIENT' }), make('simulated', { realTime: undefined })];
  const repository = createEmergencyRepository({ collection: () => collectionOf(documents) });
  assert.equal(await repository.erasePatients({ before: new Date(5000) }), 3);
  assert.deepEqual(documents.filter(({ place }) => place).map(({ _id }) => _id), ['new', 'open', 'simulated']);
  assert.equal(await repository.erasePatients({ before: new Date(5000) }), 0);
});

test('an admin can delete the place of one closed call at once', async (t) => {
  const closed = { id: 'b'.repeat(24), realTime: true, status: 'COMPLETED', place: PLACE };
  const { send, erased, audited } = await serve(t, { world: withCall(), stored: [closed] });
  const admin = { id: 'r', username: 'root', role: 'admin' };
  assert.equal((await send('DELETE', `/emergencies/${closed.id}/patient`)).status, 403);
  assert.equal((await send('DELETE', `/emergencies/${ID}/patient`, null, admin)).status, 409, 'the crew still needs it');
  assert.equal((await send('DELETE', `/emergencies/${closed.id}/patient`, null, admin)).status, 204);
  assert.equal((await send('DELETE', `/emergencies/${'c'.repeat(24)}/patient`, null, admin)).status, 404);
  assert.equal(erased[0], closed.id);
  assert.deepEqual(audited.map(({ action, target }) => [action, target]), [['patient.erase', closed.id]]);
});

test('the number of days is a setting', () => {
  const env = { MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig(env).patientDataDays, 30);
  assert.equal(readConfig({ ...env, PATIENT_DATA_DAYS: '7' }).patientDataDays, 7);
  for (const wrong of ['0', '1.5', 'never', '4000']) assert.throws(() => readConfig({ ...env, PATIENT_DATA_DAYS: wrong }), /PATIENT_DATA_DAYS/);
});
