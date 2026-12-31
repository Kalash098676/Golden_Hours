// A restart must not lose a call, and nothing may count as a real arrival that nobody made.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConfig } from '../src/config.js';
import { closeTrip } from '../src/core/assignment.js';
import { asReal, canDispatch, confirmAmbulance, loseLocation, releaseAmbulance, setDuty, startGps, useDemo } from '../src/core/duty.js';
import { createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { durationsOf } from '../src/core/tripReport.js';
import { createLiveStateRepository } from '../src/db/repositories/liveState.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const fleet = [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }];
const fresh = (ambulances = fleet) => createWorld(graph, { ambulances, hospitals: [hospital] });
const run = (world, seconds) => {
  for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world));
  return world;
};
const until = (world, status) => {
  for (let i = 0; i < 6000 && world.emergencies[0].status !== status; i++) ({ world } = tick(graph, world));
  assert.equal(world.emergencies[0].status, status);
  return world;
};
const call = (world, nodeId = 'c') => createEmergency(graph, world, { id: 'job', type: 'other', severity: 1, nodeId }).world;
/** Through JSON, because the database keeps no objects of the old process. */
const restart = (world, { stored = world.emergencies, start = fresh() } = {}) => {
  const copy = JSON.parse(JSON.stringify({ snapshot: takeSnapshot(world), stored }));
  return restoreWorld(graph, start, copy.snapshot, copy.stored);
};
const phoneFleet = [{ ...fleet[0], duty: 'ON', mode: 'GPS' }];
const withPhone = (position = [0, 0]) => setDuty(startGps(graph, confirmAmbulance(fresh(), 'amb1').world, 'amb1', position).world, 'amb1', true).world;

for (const status of ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL']) {
  test(`after a restart a call goes on exactly as before: ${status}`, () => {
    let before = call(run(fresh(), 3));
    if (status !== 'WAITING') before = run(until(before, status), 0.5);
    const { world, lostIds } = restart(before);
    assert.deepEqual(lostIds, []);
    assert.equal(world.emergencies[0].status, before.emergencies[0].status);
    const [a, b] = [run(before, 400), run(world, 400)];
    assert.deepEqual([b.simTime, b.emergencies.length, b.hospitals[0].freeBeds], [a.simTime, 0, a.hospitals[0].freeBeds]);
    assert.deepEqual([b.ambulances[0].status, b.ambulances[0].nodeId], ['AVAILABLE', a.ambulances[0].nodeId]);
  });
}

test('a call that is newer than the snapshot is kept, and time does not run backwards for it', () => {
  const old = run(fresh(), 5);
  const newer = call(run(old, 1));
  const { world } = restart(old, { stored: newer.emergencies });
  assert.equal(world.emergencies[0].status, 'WAITING');
  assert.ok(world.simTime >= newer.emergencies[0].times.created);
  const sent = run(newer, 0.2); // assigned, but the snapshot does not know it
  const again = restart(old, { stored: sent.emergencies }).world;
  assert.deepEqual([again.ambulances[0].emergencyId, again.ambulances[0].status, again.hospitals[0].freeBeds], ['job', 'TO_PATIENT', 4]);
  assert.equal(run(again, 400).emergencies.length, 0);
});

test('a call that was closed after the snapshot does not come back', () => {
  const before = run(call(fresh()), 1);
  const closed = (status) => restart(before, { stored: [{ ...before.emergencies[0], status }] }).world;
  assert.deepEqual([closed('CANCELLED').emergencies.length, closed('CANCELLED').ambulances[0].status, closed('CANCELLED').hospitals[0].freeBeds], [0, 'AVAILABLE', 5]);
  assert.deepEqual([closed('COMPLETED').hospitals[0].freeBeds, closed('COMPLETED').hospitals[0].bedsFreeAt.length], [4, 1]);
});

test('without its ambulance a call waits for another one, or is reported as lost', () => {
  const other = fresh([{ id: 'amb2', code: 'AMB-2', nodeId: 'a' }]);
  const { world, lostIds } = restart(run(call(fresh()), 1), { start: other });
  assert.deepEqual([world.emergencies[0].status, lostIds], ['WAITING', []]);
  assert.equal(run(world, 1).emergencies[0].ambulanceId, 'amb2');
  const late = restart(until(call(fresh()), 'ON_SCENE'), { start: other });
  assert.deepEqual([late.world.emergencies.length, late.lostIds, late.world.hospitals[0].freeBeds], [0, ['job'], 5]);
});

test('the place of a phone is not saved, and its trip goes on when the phone is back', () => {
  const before = run(call(withPhone([0, 0.0005])), 1);
  assert.deepEqual(Object.keys(takeSnapshot(before).ambulances[0]), ['id', 'status', 'emergencyId']);
  let { world } = restart(before, { start: fresh(phoneFleet) });
  world = run(world, 60);
  assert.equal(world.emergencies[0].status, 'TO_PATIENT', 'nothing happens without a location');
  world = run(stayAt(graph, world, 'amb1', [0.001, 0.001]), 1);
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  world = run(restart(world, { start: fresh(phoneFleet) }).world, 60);
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
  for (const position of [[0.001, 0.001], [0.001, 0.0004]]) world = run(stayAt(graph, world, 'amb1', position), 1);
  assert.equal(world.emergencies[0].status, 'TO_HOSPITAL');
});

test('a phone waiting near the patient has not arrived just because the server restarted', () => {
  const before = run(call(withPhone([0, 0.0005]), 'b'), 1);
  const near = fresh([{ ...phoneFleet[0], nodeId: 'b' }]); // its home is where the patient is
  assert.equal(run(restart(before, { start: near }).world, 60).emergencies[0].status, 'TO_PATIENT');
});

test('when the driver of a real trip is disabled, the simulator does not finish it', () => {
  for (const status of ['TO_PATIENT', 'ON_SCENE']) {
    let world = run(call(withPhone(), status === 'ON_SCENE' ? 'a' : 'c'), 1);
    if (status === 'ON_SCENE') world = until(stayAt(graph, world, 'amb1', [0, 0]), status);
    world = run(releaseAmbulance(world, 'amb1').world, 3600);
    assert.deepEqual([world.emergencies[0].status, canDispatch(world.ambulances[0])], [status, false]);
  }
});

test('a dispatcher can close a trip only when it cannot go on, and it never counts as completed', () => {
  const close = (world, outcome = 'arrived') => closeTrip(world, { emergencyId: 'job', outcome, by: 'dispatcher' });
  const going = until(stayAt(graph, run(call(withPhone(), 'a'), 1), 'amb1', [0, 0]), 'ON_SCENE');
  assert.throws(() => close(run(call(withPhone()), 1)), /Nobody has reached/);
  assert.throws(() => close(going), /going on normally/);
  const silent = loseLocation(going, 'amb1').world;
  const { world, events } = close(silent);
  assert.deepEqual([events[0].emergency.status, events[0].emergency.closed.outcome, events[0].emergency.times.atHospital], ['INTERRUPTED', 'arrived', null]);
  assert.deepEqual([world.emergencies.length, world.ambulances[0].status, world.hospitals[0].bedsFreeAt.length], [0, 'AVAILABLE', 1]);
  assert.equal(close(silent, 'not_needed').world.hospitals[0].freeBeds, 5);

  const noHospital = createWorld(graph, { ambulances: fleet });
  const stuck = run(call(noHospital), 3600);
  assert.equal(stuck.emergencies[0].status, 'ON_SCENE');
  assert.equal(canDispatch(close(stuck, 'other_vehicle').world.ambulances[0]), true);
});

test('a trip that the simulator finished for a phone says so, and is no measurement', () => {
  const silent = loseLocation(run(call(withPhone()), 1), 'amb1').world;
  const { world, events } = useDemo(graph, silent, 'amb1');
  assert.equal(world.emergencies[0].finishedBySimulator, true);
  assert.equal(events.at(-1).type, 'EMERGENCY_UPDATED');
  assert.ok(Object.values(durationsOf({ ...world.emergencies[0], times: { created: 0, assigned: 1, atPatient: 2, atHospital: 3 } })).every((value) => value === null));
  assert.equal(useDemo(graph, setDuty(useDemo(graph, confirmAmbulance(fresh(), 'amb1').world, 'amb1').world, 'amb1', true).world, 'amb1').world.emergencies.length, 0);
});

test('with a real fleet only a driver on duty with a location gets a call', () => {
  const states = [{}, { duty: 'SIMULATED', mode: 'DEMO' }, { duty: 'ON', mode: 'DEMO' }, { duty: 'OFF', mode: 'DEMO' }, { duty: 'ON', mode: 'GPS' }];
  const list = states.map((state, i) => ({ id: `a${i}`, code: `AMB-${i}`, homeNodeId: 'a', ...state }));
  const world = createWorld(graph, { ambulances: startingFleet(list, true), hospitals: [hospital] });
  assert.equal(run(call(world), 60).emergencies[0].status, 'WAITING');
  assert.deepEqual(asReal({ duty: 'ON', mode: 'GPS' }), { duty: 'ON', mode: 'GPS' });
  const located = moveByGps(graph, world, 'a4', [0, 0]).world;
  assert.equal(run(call(located), 1).emergencies[0].ambulanceId, 'a4');
  assert.equal(run(call(createWorld(graph, { ambulances: startingFleet(list, false) })), 1).emergencies[0].status, 'TO_PATIENT', 'the simulation is as before');
});

test('the kind of fleet is checked at the start', () => {
  const env = { MONGODB_URI: 'mongodb://localhost', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig(env).realOnly, false);
  assert.equal(readConfig({ ...env, FLEET_MODE: 'real' }).realOnly, true);
  assert.throws(() => readConfig({ ...env, FLEET_MODE: 'live' }), /FLEET_MODE/);
  assert.throws(() => readConfig({ ...env, FLEET_MODE: 'real', SIM_SPEED: '10' }), /SIM_SPEED must be 1/);
});

test('an older server cannot overwrite the state of the one that took over', async () => {
  let record = null;
  const db = { collection: () => ({
    async findOneAndUpdate(filter, { $set }) { const before = record && { ...record }; record = { ...record, ...$set }; return before; },
    async updateOne({ owner }, { $set }) { const matchedCount = Number(record?.owner === owner); if (matchedCount) Object.assign(record, $set); return { matchedCount }; },
  }) };
  const [first, second] = [createLiveStateRepository(db, 'one'), createLiveStateRepository(db, 'two')];
  assert.equal(await first.claim(), null);
  assert.equal(await first.save({ state: { tick: 1 }, runId: 'r', realOnly: false }), true);
  assert.deepEqual(await second.claim(), { state: { tick: 1 }, runId: 'r', realOnly: false, crashes: 0 });
  assert.equal(await first.save({ state: { tick: 2 }, runId: 'r', realOnly: false }), false);
  await second.release();
  assert.equal(await first.save({ state: { tick: 3 }, runId: 'r', realOnly: false }), true);
});
