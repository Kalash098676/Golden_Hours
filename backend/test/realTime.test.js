// With real ambulances every time is UTC, so a stall or a restart cannot hide how long help took.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { atRealTime, createEmergency, createWorld } from '../src/core/engine.js';
import { restoreWorld, startingFleet, takeSnapshot } from '../src/core/restore.js';
import { indiaClock } from '../src/core/time.js';
import { hourOfDay } from '../src/core/traffic/travelTimes.js';
import { durationsOf } from '../src/core/tripReport.js';
import { createApp } from '../src/http/app.js';
import { findProblems } from '../src/monitor.js';
import { createRealClock } from '../src/sim/realClock.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const at = (text) => Date.parse(text) / 1000;
const THURSDAY = at('2026-12-31T04:30:00Z'); // 10:00 in India
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const fresh = (now) => atRealTime(createWorld(graph, { ambulances: startingFleet([{ id: 'a1', code: 'AMB-1', homeNodeId: 'a' }], true), hospitals: [hospital] }), now).world;
const call = { id: 'job', type: 'other', severity: 1, nodeId: 'c' };

/** A server whose clocks the test controls. */
function start({ now = THURSDAY, world = fresh(now) } = {}) {
  const time = { wall: now * 1000, steady: 0 };
  const events = [];
  const clock = createRealClock({ from: world.simTime, wall: () => time.wall, steady: () => time.steady });
  const runner = createSimRunner({ graph, world, realOnly: true, clock, onState() {}, onEvents: (list) => events.push(...list), onError: assert.fail });
  return {
    time, runner, events, world: () => runner.getWorld(),
    pass(seconds, elapsedMs = 100) { time.wall += seconds * 1000; time.steady += seconds * 1000; runner.step(elapsedMs); },
  };
}
const alerts = (world) => [...findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).keys()];

test('a stall of the server counts as waiting time, and the alert comes', () => {
  const server = start();
  server.runner.createEmergency(call);
  assert.equal(server.world().emergencies[0].times.created, THURSDAY);
  assert.deepEqual(alerts(server.world()), []);
  server.pass(301);
  assert.equal(server.world().simTime, THURSDAY + 301);
  assert.deepEqual(alerts(server.world()), ['waiting']);
});

test('a call made right after a stall gets the time of now', () => {
  const server = start();
  server.time.wall += 90_000;
  server.time.steady += 90_000;
  assert.equal(server.runner.createEmergency(call).times.created, THURSDAY + 90);
});

test('the time while the server was down counts', () => {
  const before = createEmergency(graph, fresh(THURSDAY), call).world;
  const saved = JSON.parse(JSON.stringify(takeSnapshot(before)));
  const { world } = restoreWorld(graph, fresh(THURSDAY + 600), saved, before.emergencies);
  assert.equal(world.simTime, THURSDAY + 600);
  assert.deepEqual(alerts(world), ['waiting']);
  assert.equal(world.emergencies[0].realTime, true);
});

test('hour and kind of day are those of India', () => {
  const clockOf = (text) => { const world = fresh(at(text)); return [world.clock.dayType, hourOfDay(world)]; };
  assert.deepEqual(clockOf('2026-12-31T04:30:00Z'), ['weekday', 10]);
  assert.deepEqual(clockOf('2027-01-01T18:29:59Z'), ['weekday', 23], 'Friday, just before midnight');
  assert.deepEqual(clockOf('2027-01-01T18:30:00Z'), ['weekend', 0], 'Saturday');
  assert.deepEqual(clockOf('2027-01-03T18:30:00Z'), ['weekday', 0], 'Monday');
  assert.equal(indiaClock(THURSDAY).dayType, 'weekday');
});

test('at midnight the traffic changes, also when a command comes first', () => {
  for (const act of [(server) => server.pass(2), (server) => { server.time.wall += 2000; server.time.steady += 2000; server.runner.createEmergency(call); }]) {
    const server = start({ now: at('2027-01-01T18:29:59Z') });
    act(server);
    assert.ok(server.events.some(({ type }) => type === 'TRAFFIC_UPDATED'));
    assert.equal(server.world().clock.dayType, 'weekend');
  }
});

test('a clock that is set back never makes a trip shorter', () => {
  const server = start();
  server.runner.createEmergency(call);
  server.pass(60);
  server.time.wall -= 3600_000; // someone corrects the clock of the server
  server.pass(60);
  assert.equal(server.world().simTime, THURSDAY + 120);
  server.runner.change((world) => ({ world: { ...world, emergencies: [] }, events: [] }));
  server.pass(1);
  assert.equal(server.world().simTime, THURSDAY - 3600 + 121, 'without an open call the right time comes back');
});

test('calls saved before there was real time go on, but are no measurement', () => {
  const old = { ...call, position: [0.001, 0.001], status: 'WAITING', ambulanceId: null, hospitalId: null, hospitalName: null,
    times: { created: 40, assigned: null, atPatient: null, leftScene: null, atHospital: null }, routes: [], reroutes: [], severityLog: [], secondsAtRed: 0 };
  const state = { tick: 1000, simTime: 100, clock: { dayType: 'weekday', startSeconds: 0 }, corridor: { enabled: true, thresholdSeconds: 10 }, congestion: [], ambulances: [], hospitals: [], emergencies: [old] };
  const [restored] = restoreWorld(graph, fresh(THURSDAY), state, [old]).world.emergencies;
  assert.deepEqual([restored.times.created, restored.times.assigned, restored.timesEstimated], [THURSDAY - 60, null, true]);
  assert.ok(Object.values(durationsOf({ ...restored, times: { created: 1, assigned: 2, atPatient: 3, atHospital: 4 } })).every((value) => value === null));
});

test('with real ambulances nobody can set the hour or the day', async (t) => {
  const { runner } = start();
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({ graph, runner, tokens, realOnly: true, allowedOrigins: [], pingDb: async () => {} }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  for (const body of [{ hour: 3 }, { dayType: 'weekend' }]) {
    const { status } = await fetch(`http://127.0.0.1:${server.address().port}/api/simulation`, {
      method: 'PATCH', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'u', username: 'admin', role: 'admin' })}` },
    });
    assert.equal(status, 409);
  }
});
