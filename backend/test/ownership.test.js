// Whose ambulance may go for whom is a rule of the pilot, not of the program. And one hospital never sees another one's data.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { assignmentOptions, reassign } from '../src/core/assignment.js';
import { reportBeds } from '../src/core/beds.js';
import { atRealTime, createEmergency, createWorld, tick } from '../src/core/engine.js';
import { changeHospital } from '../src/core/hospitalChoice.js';
import { restoreWorld, takeSnapshot } from '../src/core/restore.js';
import { createApp } from '../src/http/app.js';
import { findProblems } from '../src/monitor.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { eventMessage, snapshotMessage, stateMessage } from '../src/ws/messages.js';
import { visibleTo } from '../src/ws/visibility.js';
import { memoryNamed, memoryUsers, squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const NOW = 1_800_000_000;
const hospitalAt = (id, nodeId, specialties = ['general']) => ({ id, name: `Hospital ${id}`, nodeId, specialties, totalBeds: 5, freeBeds: 5 });
const place = (nodeId) => [graph.nodes.get(nodeId).lat, graph.nodes.get(nodeId).lon];

/** a1 of h1 stands next to the patient at c, a2 of h2 is far away. h2 is the closest hospital. */
function city({ ownOnly = true, h2 = ['general'] } = {}) {
  let { world } = atRealTime(createWorld(graph, {
    ambulances: [['a1', 'h1', 'c'], ['a2', 'h2', 'a']].map(([id, hospitalId, nodeId]) => ({ id, code: id === 'a1' ? 'AMB-1' : 'AMB-2', hospitalId, nodeId, duty: 'ON', mode: 'GPS' })),
    hospitals: [hospitalAt('h1', 'a'), hospitalAt('h2', 'c', h2)],
  }), NOW);
  world = { ...world, ownOnly };
  world = stayAt(graph, stayAt(graph, world, 'a1', place('c')), 'a2', place('a'));
  return reportBeds(reportBeds(world, 'h1', 3).world, 'h2', 3).world;
}
const add = (world, details = {}) => tick(graph, createEmergency(graph, world, { id: 'f'.repeat(24), type: 'other', severity: 1, nodeId: 'c', ...details }).world, { isolate: true }).world;
const chosen = (world) => { const { ambulanceId, hospitalId } = world.emergencies[0]; return [ambulanceId, hospitalId]; };

test('shared: the closest ambulance and the closest hospital, whoever owns them', () => {
  assert.deepEqual(chosen(add(city({ ownOnly: false }))), ['a1', 'h2']);
  assert.deepEqual(chosen(add(city({ ownOnly: false }), { forHospital: 'h2' })), ['a1', 'h2']);
});

test('not shared: an ambulance takes patients only to its own hospital', () => {
  assert.deepEqual(chosen(add(city())), ['a1', 'h1']);
});

test('not shared: a call of one hospital gets only an ambulance of that hospital', () => {
  assert.deepEqual(chosen(add(city(), { forHospital: 'h2' })), ['a2', 'h2']);
});

test('not shared: if no ambulance may go, a person hears of it at once and can send any', () => {
  let world = city();
  world = { ...world, ambulances: world.ambulances.filter(({ id }) => id === 'a1') };
  world = add(world, { forHospital: 'h2' });
  assert.deepEqual([...chosen(world), world.emergencies[0].noOwnAmbulance], [null, null, true]);
  assert.ok(findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0 }).has('sharing'));
  const [option] = assignmentOptions(graph, world, 'f'.repeat(24));
  assert.deepEqual([option.ambulanceId, option.otherHospital, option.recommended], ['a1', true, false]);
  world = tick(graph, reassign(graph, world, { emergencyId: 'f'.repeat(24), from: null, to: 'a1', by: 'staff' }).world).world;
  assert.deepEqual([...chosen(world), world.emergencies[0].noOwnAmbulance], ['a1', 'h1', undefined]);
});

test('not shared: another ambulance brings the patient to its own hospital, unless a person chose the hospital', () => {
  const world = add(city());
  const other = (from) => tick(graph, reassign(graph, from, { emergencyId: 'f'.repeat(24), from: 'a1', to: 'a2', by: 'staff' }).world).world;
  assert.deepEqual(chosen(other(world)), ['a2', 'h2']);
  assert.equal(other(world).hospitals.find(({ id }) => id === 'h1').freeBeds, 3, 'its bed is free again');
  const byHand = changeHospital(graph, add(city(), { forHospital: 'h2' }), { emergencyId: 'f'.repeat(24), from: 'h2', to: 'h1', by: 'staff' }).world;
  const moved = tick(graph, reassign(graph, byHand, { emergencyId: 'f'.repeat(24), from: 'a2', to: 'a1', by: 'staff' }).world).world;
  assert.deepEqual(chosen(moved), ['a1', 'h1']);
});

test('the own hospital cannot treat the patient: nobody is sent somewhere useless', () => {
  assert.deepEqual(chosen(add(city({ h2: ['cardiac'] }), { forHospital: 'h2' })), ['a2', null], 'its ambulance helps, and a person chooses the hospital');
  assert.deepEqual(chosen(add(city({ h2: ['cardiac'] }))), ['a1', 'h1']);
});

test('the rule is still there after a restart', () => {
  const world = add(city());
  assert.equal(restoreWorld(graph, city(), JSON.parse(JSON.stringify(takeSnapshot(world))), []).world.ownOnly, true);
  assert.equal(restoreWorld(graph, city({ ownOnly: false }), JSON.parse(JSON.stringify(takeSnapshot(world))), []).world.ownOnly, false, 'the setting decides, not the saved state');
});

test('the setting is checked at the start', () => {
  const env = { MONGODB_URI: 'mongodb://x', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig(env).ownOnly, false);
  assert.equal(readConfig({ ...env, FLEET_MODE: 'real', AMBULANCE_SHARING: 'own' }).ownOnly, true);
  assert.throws(() => readConfig({ ...env, FLEET_MODE: 'real', AMBULANCE_SHARING: 'maybe' }), /AMBULANCE_SHARING/);
  assert.throws(() => readConfig({ ...env, AMBULANCE_SHARING: 'own' }), /FLEET_MODE/);
});

const own = { id: 'd1', username: 'dispatcher-1', role: 'dispatcher', hospitalId: 'h1' };
const everyone = { id: 'd2', username: 'dispatcher-2', role: 'dispatcher' };
const MINE = '1'.repeat(24);
const THEIRS = '2'.repeat(24);
function twoCalls() {
  let world = add(city(), { id: MINE, forHospital: 'h1' });
  world = add(world, { id: THEIRS, forHospital: 'h2', nodeId: 'a' });
  assert.deepEqual(world.emergencies.map(({ ambulanceId }) => ambulanceId), ['a1', 'a2']);
  return world;
}

test('live news: a dispatcher of one hospital hears only about its calls, ambulances and beds', () => {
  const world = twoCalls();
  const ownerOf = (id) => world.ambulances.find((ambulance) => ambulance.id === id)?.hospitalId;
  const see = (message, user = own) => visibleTo(user, message, ownerOf);
  const { payload } = see(snapshotMessage(graph, world, {}));
  assert.deepEqual([payload.ambulances.map(({ id }) => id), payload.emergencies.map(({ id }) => id)], [['a1'], [MINE]]);
  assert.deepEqual(payload.hospitals.map(({ freeBeds }) => freeBeds), [2, null]);
  assert.deepEqual(see(stateMessage(graph, world, {})).payload.ambulances.map(({ id }) => id), ['a1']);
  const [mine, theirs] = world.emergencies.map((emergency) => eventMessage(graph, { type: 'EMERGENCY_UPDATED', emergency }));
  assert.deepEqual([see(mine)?.payload.id, see(theirs)], [MINE, null]);
  const [h1, h2] = world.hospitals.map((hospital) => eventMessage(graph, { type: 'HOSPITAL_UPDATED', hospital }, world));
  assert.deepEqual([see(h1)?.payload.id, see(h2)], ['h1', null]);
  assert.equal(see(eventMessage(graph, { type: 'ROUTE_UPDATED', ambulance: world.ambulances[1] })), null);
  for (const type of ['phones.updated', 'signal.decision', 'something.new']) assert.equal(see({ type, payload: {} }), null, type);
  assert.equal(see(snapshotMessage(graph, world, {}), everyone).payload.emergencies.length, 2, 'the others see everything, as before');
  const taken = { ...world.emergencies[1], forHospital: undefined, reassigned: [{ from: 'a1', to: 'a2' }] };
  assert.deepEqual(see({ type: 'emergency.updated', payload: taken }), { type: 'emergency.hidden', payload: { id: THEIRS } });
});

test('over HTTP a dispatcher of one hospital cannot reach anything of another one', async (t) => {
  const runner = createSimRunner({ graph, world: twoCalls(), realOnly: true, onState() {}, onEvents() {}, onError: assert.fail });
  const saved = () => runner.getWorld().emergencies;
  const tokens = createTokens('x'.repeat(40));
  let asked;
  const users = memoryUsers();
  const server = createServer(createApp({
    graph, runner, tokens, users, realOnly: true, allowedOrigins: [], pingDb: async () => {},
    ambulances: memoryNamed('code', [{ id: 'a1', code: 'AMB-1', hospitalId: 'h1' }, { id: 'a2', code: 'AMB-2', hospitalId: 'h2' }]),
    hospitals: memoryNamed('name', [hospitalAt('h1', 'a'), hospitalAt('h2', 'c')]),
    emergencies: {
      newId: () => '3'.repeat(24), findByRequestKey: async () => null,
      findById: async (id) => saved().find((each) => each.id === id) ?? null, listRecent: async (query) => { asked = query; return []; },
    },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (method, path, user = own, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: body && JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign(user)}` },
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  for (const [method, path, body] of [
    ['GET', ''], ['GET', '/options'], ['GET', '/hospitals'], ['GET', '/routes'], ['POST', '/assign', { from: 'a2', to: 'a1' }], ['POST', '/route', { via: 'ab' }],
    ['POST', '/hospital', { from: 'h2', to: 'h1' }], ['POST', '/cancel', { reason: 'not_needed' }], ['POST', '/close', { outcome: 'arrived', reason: 'mistake' }],
  ]) {
    assert.equal((await send(method, `/emergencies/${THEIRS}${path}`, own, body)).status, 404, `${method} ${path}`);
  }
  assert.equal(saved().length, 2, 'nothing happened to the call');
  assert.equal((await send('GET', `/emergencies/${MINE}`)).status, 200);
  assert.deepEqual((await send('GET', `/emergencies/${MINE}/options`)).body.map(({ ambulanceId }) => ambulanceId), ['a1']);
  assert.equal((await send('POST', `/emergencies/${MINE}/assign`, own, { from: 'a1', to: 'a2' })).status, 409);
  const beds = (list) => list.map(({ freeBeds }) => freeBeds);
  assert.deepEqual(beds((await send('GET', '/hospitals')).body), [2, null]);
  assert.deepEqual(beds((await send('GET', `/emergencies/${MINE}/hospitals`)).body), [2, null]);
  assert.deepEqual((await send('GET', '/ambulances')).body.map(({ id }) => id), ['a1']);
  await send('GET', '/emergencies');
  assert.deepEqual(asked.scope, { hospitalId: 'h1', ambulanceIds: ['a1'] });
  for (const path of ['/analytics/summary', '/analytics/trips', '/phones', '/signals', '/coverage', '/races', '/overview', '/users']) assert.equal((await send('GET', path)).status, 403, path);
  assert.equal((await send('POST', '/ambulances/a2/reposition', own, { nodeId: 'a' })).status, 403);

  const made = await send('POST', '/emergencies', own, { position: place('b'), type: 'other', severity: 2, requestKey: 'x'.repeat(20), evenIfNearby: true });
  assert.deepEqual([made.status, made.body.forHospital], [201, 'h1']);
  const admin = { id: 'root', username: 'admin', role: 'admin' };
  assert.equal((await send('POST', '/users', admin, { hospitalId: 'nobody', person: 'Test Person' })).status, 404);
  assert.equal((await send('POST', '/users', admin, { hospitalId: 'h2', person: 'Test Person' })).status, 201);
  assert.equal(users.list.at(-1).hospitalId, 'h2');
  assert.equal((await send('POST', '/users', admin, { person: 'Test Person' })).status, 201);
  assert.equal(users.list.at(-1).hospitalId, undefined);
});
