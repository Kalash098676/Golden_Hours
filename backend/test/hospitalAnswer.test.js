// A hospital says yes or no to a patient, and a dispatcher has the last word on where the patient goes.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { knownFreeBeds, reportBeds } from '../src/core/beds.js';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { answerPatient, changeHospital, hospitalOptions } from '../src/core/hospitalChoice.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { hospitalOverview } from '../src/http/hospitalView.js';
import { findProblems } from '../src/monitor.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { visibleTo } from '../src/ws/visibility.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const JOB = 'f'.repeat(24);
const hospitalAt = (id, nodeId, specialties = ['general']) => ({ id, name: `Hospital ${id}`, nodeId, specialties, totalBeds: 5, freeBeds: 5 });
const hospitals = [hospitalAt('h1', 'c'), hospitalAt('h2', 'd'), hospitalAt('h3', 'a', ['cardiac'])];
const next = (world) => tick(graph, world, { isolate: true }).world;

/** h1 and h2 have 2 beds each, h1 is closest and gets the patient. */
function start({ status } = {}) {
  let { world } = atRealTime(createWorld(graph, { ambulances: startingFleet([{ id: 'amb', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true), hospitals }), NOW);
  for (const id of ['h1', 'h2']) ({ world } = reportBeds(world, id, 2));
  world = stayAt(graph, world, 'amb', [0, 0]);
  world = next(createEmergency(graph, world, { id: JOB, type: 'other', severity: 1, nodeId: 'c' }).world);
  assert.equal(world.emergencies[0].hospitalId, 'h1');
  if (status) {
    world.emergencies[0].status = status;
    Object.assign(world.ambulances[0], { status, ...(status === 'ON_SCENE' && { route: null, goalId: null }), ...(status === 'TO_HOSPITAL' && { goalId: 'c' }) });
  }
  return world;
}
const call = (world) => world.emergencies[0];
const beds = (world, id) => knownFreeBeds(world, world.hospitals.find((hospital) => hospital.id === id));
const answer = (world, change) => answerPatient(world, { emergencyId: JOB, hospitalId: 'h1', by: 'care', ...change }).world;
const move = (world, change) => changeHospital(graph, world, { emergencyId: JOB, from: 'h1', to: 'h2', by: 'staff', ...change }).world;

test('a hospital accepts, and the answer is kept', () => {
  const world = answer(start(), { accept: true });
  assert.deepEqual(call(world).hospitalAnswer, { accepted: true, by: 'care', simTime: NOW });
  assert.equal(call(next(world)).hospitalId, 'h1');
});

test('after a refusal the next hospital is found, and never the same one again', () => {
  let world = answer(start(), { accept: false, reason: 'no_specialist' });
  assert.deepEqual([call(world).hospitalId, beds(world, 'h1')], [null, 2]);
  world = next(world);
  assert.deepEqual([call(world).hospitalId, call(world).hospitalAnswer], ['h2', null]);
  world = next(answerPatient(world, { emergencyId: JOB, hospitalId: 'h2', accept: false, reason: 'no_specialist', by: 'care2' }).world);
  assert.equal(call(world).hospitalId, null, 'both refused, and h3 has no general department');
  assert.deepEqual(call(world).refusals.map(({ hospitalId, reason }) => [hospitalId, reason]), [['h1', 'no_specialist'], ['h2', 'no_specialist']]);
});

test('"no bed" also corrects the number of free beds', () => {
  assert.equal(beds(answer(start(), { accept: false, reason: 'no_bed' }), 'h1'), 0);
});

test('a refusal during the drive turns nobody around by itself, but a person hears of it', () => {
  const world = next(answer(start({ status: 'TO_HOSPITAL' }), { accept: false, reason: 'no_bed' }));
  assert.deepEqual([call(world).hospitalId, call(world).hospitalAnswer.accepted, world.ambulances[0].goalId], ['h1', false, 'c']);
  assert.ok(findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).has('refused'));
  const moved = move(world);
  assert.deepEqual([call(moved).hospitalId, moved.ambulances[0].goalId, moved.ambulances[0].status, call(moved).hospitalAnswer], ['h2', 'd', 'TO_HOSPITAL', null]);
  assert.ok(!findProblems({ world: moved, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).has('refused'));
});

test('a dispatcher can change the hospital at every step, and the beds follow', () => {
  for (const status of [undefined, 'ON_SCENE', 'TO_HOSPITAL']) {
    const world = next(move(start({ status })));
    assert.deepEqual([call(world).hospitalId, beds(world, 'h1'), beds(world, 'h2')], ['h2', 2, 1], status);
    assert.deepEqual(call(world).hospitalChanges, [{ from: 'h1', to: 'h2', by: 'staff', simTime: NOW }]);
  }
});

test('a dispatcher may also choose one that refused, is full or has another department, because they can call there', () => {
  let world = next(answer(start(), { accept: false, reason: 'no_bed' }));
  world = move(world, { from: 'h2', to: 'h1' });
  assert.deepEqual([call(world).hospitalId, call(world).bedUnconfirmed, beds(world, 'h1')], ['h1', true, 0]);
  assert.equal(call(move(start(), { to: 'h3' })).hospitalId, 'h3');
});

test('two dispatchers do not undo each other without knowing', () => {
  assert.throws(() => move(move(start())), /just changed/);
  assert.throws(() => move(start(), { to: 'h1' }), /already/);
  assert.throws(() => move(start(), { to: 'nobody' }), /not on the list/);
});

test('the list says what is known about each hospital', () => {
  const world = next(answer(start(), { accept: false, reason: 'no_specialist' }));
  const list = hospitalOptions(graph, world, JOB);
  assert.deepEqual(list.map(({ hospitalId, freeBeds, suitable, refused, current }) => [hospitalId, freeBeds, suitable, refused, current]), [
    ['h2', 1, true, false, true], ['h1', 2, true, true, false], ['h3', null, false, false, false],
  ]);
  assert.ok(list.every(({ seconds }) => seconds >= 0));
});

test('in the simulation a dispatcher can change the hospital too, but nobody answers for one', () => {
  let world = createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a' }], hospitals });
  world = tick(graph, createEmergency(graph, world, { id: JOB, type: 'other', severity: 1, nodeId: 'c' }).world).world;
  assert.throws(() => answer(world, { accept: true }), /simulated/);
  const moved = tick(graph, move(world)).world;
  assert.deepEqual([call(moved).hospitalId, beds(moved, 'h1'), beds(moved, 'h2')], ['h2', 5, 4]);
  const full = { ...world, hospitals: world.hospitals.map((hospital) => ({ ...hospital, freeBeds: 0 })) };
  assert.throws(() => move(full), /no free bed/);
});

test('refusals survive a restart, and a driver does not see who answered', () => {
  const world = next(answer(start(), { accept: false, reason: 'closed' }));
  const fresh = atRealTime(createWorld(graph, { ambulances: startingFleet([{ id: 'amb', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true), hospitals }), NOW).world;
  const restored = restoreWorld(graph, fresh, JSON.parse(JSON.stringify(takeSnapshot(world))), []).world;
  assert.equal(call(restored).refusals[0].hospitalId, 'h1');
  const { payload } = visibleTo({ role: 'driver', ambulanceId: 'amb' }, { type: 'emergency.updated', payload: call(answerPatient(world, { emergencyId: JOB, hospitalId: 'h2', accept: true, by: 'c' }).world) });
  for (const field of ['hospitalAnswer', 'refusals', 'hospitalChanges']) assert.ok(!Object.hasOwn(payload, field), field);
});

test('over HTTP a hospital answers only for its own patients, and reasons come from a list', async (t) => {
  const runner = createSimRunner({ graph, world: start(), realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({ graph, runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {} }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (method, path, user, body) => (await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', ...user })}` },
  })).status;
  const own = { role: 'hospital', hospitalId: 'h1' };
  const path = `/hospital/patients/${JOB}/answer`;
  assert.equal(await send('POST', path, { role: 'hospital', hospitalId: 'h2' }, { accept: false, reason: 'no_bed' }), 409);
  for (const body of [{}, { accept: 'yes' }, { accept: false }, { accept: false, reason: 'Mr Test is too ill' }, { accept: true, reason: 'no_bed' }]) assert.equal(await send('POST', path, own, body), 400);
  assert.equal(await send('POST', path, own, { accept: true }), 204);
  assert.equal(hospitalOverview(graph, runner.getWorld(), 'h1').incoming[0].accepted, true);
  assert.equal(await send('GET', `/emergencies/${JOB}/hospitals`, { role: 'dispatcher' }), 200);
  for (const body of [{ to: 'h2' }, { from: 'h1' }, { from: 1, to: 'h2' }]) assert.equal(await send('POST', `/emergencies/${JOB}/hospital`, { role: 'dispatcher' }, body), 400);
  assert.equal(await send('POST', `/emergencies/${JOB}/hospital`, { role: 'dispatcher' }, { from: 'h1', to: 'h2' }), 204);
  assert.equal(call(runner.getWorld()).hospitalId, 'h2');
});
