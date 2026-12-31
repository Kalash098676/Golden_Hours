// During a trip an ambulance is followed everywhere, also where our map has no roads.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { readConfig } from '../src/config.js';
import { canDispatch, confirmAmbulance, setDuty, startGps, useDemo } from '../src/core/duty.js';
import { createEmergency, createWorld, moveByGps, tick } from '../src/core/engine.js';
import { projectOnEdge } from '../src/core/gps.js';
import { edgesNear, serviceAreaOf } from '../src/core/routing/nearby.js';
import { createApp } from '../src/http/app.js';
import { hospitalOverview } from '../src/http/hospitalView.js';
import { loadGraph } from '../src/loadGraph.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { stateMessage } from '../src/ws/messages.js';
import { squareGraph, stayAt } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const OUTSIDE = [0.02, 0.02]; // more than 2 km from every road
const run = (world, seconds = 1) => { for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world)); return world; };
const ready = () => {
  const { world } = confirmAmbulance(createWorld(graph, { ambulances: [{ id: 'amb', code: 'AMB-1', nodeId: 'a', hospitalId: 'h1' }], hospitals: [hospital] }), 'amb');
  return setDuty(startGps(graph, world, 'amb', [0, 0]).world, 'amb', true).world;
};
const onTrip = () => run(createEmergency(graph, ready(), { id: 'job', type: 'other', severity: 1, nodeId: 'c' }).world);
const shown = (world) => stateMessage(graph, world, {}).payload.ambulances[0];

test('leaving the map and coming back does not lose the trip', () => {
  let { world, events } = moveByGps(graph, onTrip(), 'amb', OUTSIDE);
  world = run(world);
  assert.deepEqual([shown(world).position, shown(world).noRoute, shown(world).etaSeconds, shown(world).status], [OUTSIDE, true, null, 'TO_PATIENT']);
  assert.equal(events.at(-1).type, 'ROUTE_UPDATED');
  assert.equal(moveByGps(graph, world, 'amb', [0.021, 0.02]).events.length, 0, 'told once');
  assert.equal(hospitalOverview(graph, world, 'h1').incoming[0].arrivalSeconds, null, 'no made-up time for the hospital');
  world = run(stayAt(graph, world, 'amb', [0, 0.0005]));
  assert.deepEqual([shown(world).noRoute, shown(world).etaSeconds > 0], [false, true]);
  world = run(stayAt(graph, world, 'amb', [0.001, 0.001]));
  assert.equal(world.emergencies[0].status, 'ON_SCENE');
});

test('leaving the patient outside the map still starts the way to the hospital', () => {
  let world = run(stayAt(graph, onTrip(), 'amb', [0.001, 0.001]));
  world = run(stayAt(graph, world, 'amb', OUTSIDE));
  assert.deepEqual([world.emergencies[0].status, shown(world).noRoute], ['TO_HOSPITAL', true]);
  world = run(stayAt(graph, world, 'amb', [0.001, 0]));
  assert.deepEqual([world.emergencies.length, shown(world).noRoute], [0, false]);
});

test('a free ambulance outside the roads gets no call, because nobody knows how long it needs', () => {
  const world = moveByGps(graph, ready(), 'amb', OUTSIDE).world;
  assert.deepEqual([canDispatch(world.ambulances[0]), shown(world).offMap], [false, true]);
  assert.equal(canDispatch(moveByGps(graph, world, 'amb', [0, 0]).world.ambulances[0]), true);
});

test('in the simulation, the simulator can finish a trip that has left the map', () => {
  const lost = run(moveByGps(graph, onTrip(), 'amb', OUTSIDE).world);
  assert.equal(run(useDemo(graph, lost, 'amb').world, 120).emergencies[0].status, 'ON_SCENE');
});

test('nearby roads are found quickly, and are the same as in a search of all roads', async () => {
  const city = await loadGraph(new Map());
  const [south, west, north, east] = serviceAreaOf(city);
  for (let i = 0; i < 300; i++) {
    const position = [south + ((i * 0.618) % 1) * (north - south), west + ((i * 0.382) % 1) * (east - west)];
    const far = 300;
    const slow = [...city.edges.values()].filter((edge) => projectOnEdge(edge, position).distance <= far).map(({ id }) => id).sort();
    const quick = edgesNear(city, position, far).filter((edge) => projectOnEdge(edge, position).distance <= far).map(({ id }) => id).sort();
    assert.deepEqual(quick, slow);
  }
});

test('the area is a setting', () => {
  const env = { MONGODB_URI: 'mongodb://localhost', JWT_SECRET: 'x'.repeat(40) };
  assert.equal(readConfig(env).serviceArea, null, 'then it is the map');
  assert.deepEqual(readConfig({ ...env, SERVICE_AREA: '12.8, 77.4, 13.1, 77.8' }).serviceArea, [12.8, 77.4, 13.1, 77.8]);
  for (const wrong of ['12', '13,77,12,78', '1,2,3,x', '0,0,99,0']) assert.throws(() => readConfig({ ...env, SERVICE_AREA: wrong }), /SERVICE_AREA/);
});

test('over HTTP the place of a free ambulance is refused outside the area, and accepted during a trip', async (t) => {
  const runner = createSimRunner({ graph, world: ready(), onState() {}, onEvents() {}, onError: assert.fail });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {}, serviceArea: [-0.01, -0.01, 0.01, 0.01],
    ambulances: { update: async () => {}, listActive: async () => [{ id: 'amb', code: 'AMB-1' }] }, hospitals: { listActive: async () => [] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = (path, position) => fetch(`http://127.0.0.1:${server.address().port}/api/driver${path}`, {
    method: position ? 'POST' : 'GET', body: position && JSON.stringify({ mode: 'GPS', position }),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.sign({ id: 'd', username: 'd', role: 'driver', ambulanceId: 'amb' })}` },
  });
  assert.deepEqual((await (await send('/ambulance')).json()).serviceArea, [-0.01, -0.01, 0.01, 0.01]);
  const refused = await send('/location', OUTSIDE);
  assert.deepEqual([refused.status, (await refused.json()).error.code], [400, 'OUTSIDE_AREA']);
  runner.createEmergency({ id: 'job', type: 'other', severity: 1, nodeId: 'c' });
  runner.step(100);
  assert.equal((await send('/location', OUTSIDE)).status, 204);
  assert.deepEqual(runner.getWorld().ambulances[0].position, OUTSIDE);
  assert.equal((await send('/location', [95, 0])).status, 400);
});
