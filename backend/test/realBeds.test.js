// With real hospitals a bed number is only what a person said, and it gets old. Unknown must never look like free.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { cancelEmergency, closeTrip } from '../src/core/assignment.js';
import { BEDS_VALID_SECONDS, bedView, reportBeds } from '../src/core/beds.js';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { updateHospital } from '../src/core/fleet.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { hospitalOverview } from '../src/http/hospitalView.js';
import { liveOverview } from '../src/http/routes/overview.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { snapshotMessage } from '../src/ws/messages.js';
import { memoryNamed, squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const hospitalAt = (id, nodeId) => ({ id, name: `Hospital ${id}`, nodeId, specialties: ['general'], totalBeds: 5, freeBeds: 5 });
const fleet = () => startingFleet([{ id: 'amb', code: 'AMB-1', homeNodeId: 'a', duty: 'ON', mode: 'GPS' }], true);
/** h1 is close to the patient, h2 is farther away. */
const city = (now = NOW) => atRealTime(createWorld(graph, { ambulances: fleet(), hospitals: [hospitalAt('h1', 'c'), hospitalAt('h2', 'a')] }), now).world;
function withCall(world) {
  const ready = stayAt(graph, world, 'amb', [0, 0]);
  return tick(graph, createEmergency(graph, ready, { id: 'job', type: 'other', severity: 1, nodeId: 'c' }).world).world;
}
const bedsOf = (world, id) => bedView(world, world.hospitals.find((hospital) => hospital.id === id)).freeBeds;
const after = (world, seconds) => tick(graph, atRealTime(world, world.simTime + seconds).world).world;

test('a number that nobody has confirmed is unknown, everywhere', () => {
  const world = city();
  assert.equal(bedsOf(world, 'h1'), null);
  assert.deepEqual(snapshotMessage(graph, world, {}).payload.hospitals[0], { id: 'h1', name: 'Hospital h1', freeBeds: null, bedsAt: null });
  assert.equal(hospitalOverview(graph, world, 'h1').freeBeds, null);
  assert.deepEqual(liveOverview(world).beds, { free: 0, total: 10, unknown: 2 });
});

test('a reported number is known, says when it was reported, and gets old', () => {
  const { world } = reportBeds(city(), 'h1', 3);
  assert.deepEqual(bedView(world, world.hospitals[0]), { freeBeds: 3, bedsAt: NOW });
  assert.equal(bedsOf(after(world, BEDS_VALID_SECONDS - 1), 'h1'), 3);
  assert.equal(bedsOf(after(world, BEDS_VALID_SECONDS + 1), 'h1'), null);
  assert.equal(bedView(after(world, BEDS_VALID_SECONDS + 1), world.hospitals[0]).bedsAt, NOW, 'the page can say how old it is');
  assert.throws(() => reportBeds(city(), 'h1', 6), /more than total/);
});

test('a confirmed bed goes before a closer hospital that has not said anything, and a full one is left out', () => {
  let world = withCall(reportBeds(city(), 'h2', 1).world);
  assert.deepEqual([world.emergencies[0].hospitalId, world.emergencies[0].bedUnconfirmed, bedsOf(world, 'h2')], ['h2', undefined, 0]);
  world = withCall(reportBeds(city(), 'h1', 0).world);
  assert.deepEqual([world.emergencies[0].hospitalId, world.emergencies[0].bedUnconfirmed], ['h2', true], 'only an unknown one is left: suggested, and marked');
  world = withCall(reportBeds(reportBeds(city(), 'h1', 0).world, 'h2', 0).world);
  assert.equal(world.emergencies[0].hospitalId, null, 'both are full');
});

test('no bed becomes free by itself', () => {
  let world = withCall(reportBeds(city(), 'h1', 1).world);
  Object.assign(world.ambulances[0], { status: 'TO_HOSPITAL', goalId: 'c', told: 'TO_HOSPITAL' });
  world.emergencies[0].status = 'TO_HOSPITAL';
  world = tick(graph, world).world;
  assert.equal(world.emergencies.length, 0, 'arrived');
  assert.equal(bedsOf(after(world, 1801), 'h1'), 0);
});

test('a bed that was held is given back once, and one that was only hoped for is not', () => {
  const cancel = { emergencyId: 'job', reason: 'not_needed', by: 'x' };
  assert.equal(bedsOf(cancelEmergency(graph, withCall(reportBeds(city(), 'h1', 2).world), cancel).world, 'h1'), 2);
  let world = withCall(city());
  world = reportBeds(world, 'h1', 2).world; // reported while the patient is on the way: this patient is not counted
  assert.equal(bedsOf(cancelEmergency(graph, world, cancel).world, 'h1'), 2);
  world = withCall(reportBeds(city(), 'h1', 2).world);
  world.emergencies[0].status = 'ON_SCENE';
  assert.equal(bedsOf(closeTrip(world, { emergencyId: 'job', outcome: 'arrived', reason: 'mistake', by: 'x' }).world, 'h1'), 1);
});

test('after a restart the age still counts, and an old state of the simulation says nothing', () => {
  const { world } = reportBeds(city(), 'h1', 3);
  const saved = JSON.parse(JSON.stringify(takeSnapshot(world)));
  assert.equal(bedsOf(restoreWorld(graph, city(NOW + 60), saved, []).world, 'h1'), 3);
  assert.equal(bedsOf(restoreWorld(graph, city(NOW + BEDS_VALID_SECONDS + 60), saved, []).world, 'h1'), null);
  const simulated = createWorld(graph, { ambulances: [], hospitals: [hospitalAt('h1', 'c')] });
  assert.equal(bedsOf(restoreWorld(graph, city(), takeSnapshot(simulated), []).world, 'h1'), null);
});

test('an admin confirms a number too, but not by changing something else', () => {
  assert.equal(bedsOf(updateHospital(city(), 'h1', { freeBeds: 2 }).world, 'h1'), 2);
  assert.equal(bedsOf(updateHospital(city(), 'h1', { specialties: ['general', 'cardiac'] }).world, 'h1'), null);
});

test('the simulation keeps its own beds', () => {
  const world = createWorld(graph, { ambulances: [], hospitals: [hospitalAt('h1', 'c')] });
  assert.deepEqual(bedView(world, world.hospitals[0]), { freeBeds: 5 });
  assert.throws(() => reportBeds(world, 'h1', 3), /simulated/);
});

test('a hospital reports only its own beds', async (t) => {
  const runner = createSimRunner({ graph, world: city(), realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const hospitals = memoryNamed('name', [hospitalAt('h1', 'c'), hospitalAt('h2', 'a')]);
  const server = createServer(createApp({ graph, runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {}, hospitals }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const post = async (body, user) => (await fetch(`http://127.0.0.1:${server.address().port}/api/hospital/beds`, {
    method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'u', ...user })}` },
  })).status;
  const own = { role: 'hospital', hospitalId: 'h1' };
  assert.equal(await post({ freeBeds: 4 }, own), 204);
  assert.deepEqual([bedsOf(runner.getWorld(), 'h1'), bedsOf(runner.getWorld(), 'h2')], [4, null]);
  assert.equal(await post({ freeBeds: 4, freeIcuBeds: 2 }, own), 204);
  assert.equal(bedView(runner.getWorld(), runner.getWorld().hospitals[0]).freeIcuBeds, 2);
  assert.equal(await post({ freeBeds: 1, freeIcuBeds: 2 }, own), 409);
  for (const body of [{ freeBeds: 4, freeIcuBeds: -1 }, {}, { freeBeds: -1 }, { freeBeds: 1.5 }, { freeBeds: '3' }, { freeBeds: 2, hospitalId: 'h2' }]) assert.equal(await post(body, own), 400);
  assert.equal(await post({ freeBeds: 6 }, own), 409);
  assert.equal(await post({ freeBeds: 1 }, { role: 'driver', ambulanceId: 'amb' }), 403);
});

test('ICU beds are shown only while the hospital stands by the number', () => {
  const { world } = reportBeds(city(), 'h1', 3, 1);
  const view = (now) => bedView(now, now.hospitals[0]).freeIcuBeds;
  assert.equal(view(world), 1);
  assert.equal(view(after(world, BEDS_VALID_SECONDS + 1)), null, 'too old is unknown');
  assert.equal(view(reportBeds(world, 'h1', 2).world), undefined, 'a report without ICU beds does not confirm the old number');
  assert.equal(view(updateHospital(world, 'h1', { freeBeds: 4 }).world), undefined);
  assert.throws(() => reportBeds(city(), 'h1', 1, 2), /cannot be more/);
  const saved = JSON.parse(JSON.stringify(takeSnapshot(world)));
  assert.equal(view(restoreWorld(graph, city(), saved, []).world), 1, 'it survives a restart');
});
