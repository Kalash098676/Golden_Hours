// Who gets calls, and ambulances that move with the phone of their driver.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { canDispatch, confirmAmbulance, loseLocation, setDuty, startGps, useDemo } from '../src/core/duty.js';
import { createEmergency, createWorld, moveByGps, repositionAmbulance, startFoundPatient, tick } from '../src/core/engine.js';
import { RuleError } from '../src/core/errors.js';
import { followRoute, projectOnEdge, routeFromPosition } from '../src/core/gps.js';
import { freeFlowSeconds } from '../src/core/routing/search.js';
import { createApp } from '../src/http/app.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { stateMessage } from '../src/ws/messages.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds: 5 };
const setup = () => createWorld(graph, { ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] });
const run = (world, seconds) => {
  for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world));
  return world;
};
const call = (world, nodeId = 'c') => createEmergency(graph, world, { id: 'job', type: 'other', severity: 1, nodeId }).world;
const status = (world) => run(call(world), 1).ambulances[0].status;
const confirmed = () => confirmAmbulance(setup(), 'amb1').world;
const onDuty = (world) => setDuty(world, 'amb1', true).world;
const withPhone = (position = [0, 0]) => onDuty(startGps(graph, confirmed(), 'amb1', position).world);

test('only an ambulance that is ready gets a call', () => {
  assert.equal(status(setup()), 'TO_PATIENT', 'the simulator runs it, because no driver took it over');
  assert.equal(status(confirmed()), 'AVAILABLE', 'setup has started');
  const located = useDemo(graph, confirmed(), 'amb1').world;
  assert.equal(status(located), 'AVAILABLE', 'still off duty');
  assert.equal(status(onDuty(located)), 'TO_PATIENT');
  assert.equal(status(setDuty(onDuty(located), 'amb1', false).world), 'AVAILABLE', 'off duty again');
  assert.equal(status(withPhone()), 'TO_PATIENT');
  assert.equal(status(loseLocation(withPhone(), 'amb1').world), 'AVAILABLE', 'the phone is silent');
});

test('the steps of the setup have an order', () => {
  assert.throws(() => useDemo(graph, setup(), 'amb1'), /Confirm/);
  assert.throws(() => startGps(graph, setup(), 'amb1', [0, 0]), /Confirm/);
  assert.throws(() => onDuty(setup()), /Confirm/);
  assert.throws(() => onDuty(confirmed()), /location first/);
  const silent = loseLocation(startGps(graph, confirmed(), 'amb1', [0, 0]).world, 'amb1').world;
  assert.throws(() => onDuty(silent), /not sending/);
  const ready = onDuty(useDemo(graph, confirmed(), 'amb1').world);
  assert.equal(confirmAmbulance(ready, 'amb1').world.ambulances[0].duty, 'ON', 'a second confirmation changes nothing');
});

test('demo mode starts at the chosen place', () => {
  const [ambulance] = useDemo(graph, confirmed(), 'amb1', 'c').world.ambulances;
  assert.deepEqual([ambulance.nodeId, ambulance.position], ['c', [0.001, 0.001]]);
});

test('a trip cannot be left, but the simulator can finish it when the phone fails', () => {
  const busy = run(call(withPhone()), 1);
  assert.throws(() => setDuty(busy, 'amb1', false), /current trip/);
  assert.throws(() => useDemo(graph, busy, 'amb1', 'b'), /current trip/);
  const taken = useDemo(graph, loseLocation(busy, 'amb1').world, 'amb1').world;
  assert.equal(run(taken, 60).ambulances[0].status, 'ON_SCENE');
  assert.throws(() => confirmAmbulance(run(call(setup()), 1), 'amb1'), /current trip/);
});

test('a driver who is not ready cannot start a trip or be moved', () => {
  const patient = { id: 'p', ambulanceId: 'amb1', type: 'other', severity: 2, reason: null, by: 'driver1', at: '' };
  assert.throws(() => startFoundPatient(graph, confirmed(), patient), /on duty/);
  assert.throws(() => repositionAmbulance(graph, confirmed(), 'amb1', 'c'), RuleError);
});

test('a position is placed on the closest road', () => {
  const { offset, distance } = projectOnEdge(graph.edges.get('ab'), [0.0001, 0.0005]);
  assert.ok(Math.abs(offset - 55.6) < 0.5 && Math.abs(distance - 11.1) < 0.2);
  const { route } = routeFromPosition(graph, [0.0001, 0.0005], 'c', freeFlowSeconds);
  assert.deepEqual([route.edgeIds, Math.round(route.offset)], [['ab', 'bc'], 56]);
});

test('a phone moves forward on its route, and a small shake does not move it back', () => {
  const route = { edgeIds: ['ab', 'bc', 'cd'], edgeIndex: 0, offset: 50 };
  assert.equal(followRoute(graph, route, [0, 0.0003]).offset, 50);
  const next = followRoute(graph, route, [0.0004, 0.001]);
  assert.deepEqual([next.edgeIndex, Math.round(next.offset)], [1, 44]);
  assert.equal(followRoute(graph, { ...route, edgeIds: ['ab', 'bc'] }, [0.001, 0.0001]), null, 'on another road');
});

test('the phone moves the ambulance through a whole trip, and the simulation does not', () => {
  let world = run(call(withPhone()), 60);
  assert.deepEqual([world.ambulances[0].status, world.ambulances[0].position], ['TO_PATIENT', [0, 0]], 'the phone stood still');
  const go = (position, seconds = 1) => { world = run(moveByGps(graph, world, 'amb1', position).world, seconds); return world.ambulances[0]; };
  assert.equal(go([0, 0.0008]).status, 'TO_PATIENT');
  assert.equal(go([0.0009, 0.001], 400).status, 'ON_SCENE', 'it waits until the crew drives away');
  assert.equal(go([0.001, 0.0004]).status, 'TO_HOSPITAL');
  const { routes } = world.emergencies[0];
  assert.deepEqual(routes.map(({ leg, edgeIds }) => [leg, edgeIds]), [['TO_PATIENT', []], ['TO_HOSPITAL', []]], 'the roads are not saved');
  assert.equal(go([0.001, 0.0001]).status, 'AVAILABLE');
});

test('a phone that leaves the route gets a new one', () => {
  const world = run(call(withPhone(), 'b'), 1);
  const moved = moveByGps(graph, world, 'amb1', [0.001, 0.0005]);
  assert.deepEqual(moved.events.map(({ type }) => type), ['ROUTE_UPDATED']);
  assert.deepEqual(moved.world.ambulances[0].route.edgeIds, ['cd', 'da', 'ab']);
  assert.equal(moveByGps(graph, moved.world, 'amb1', [0.001, 0.0004]).events.length, 0);
});

test('a driver with a phone who finds a patient is with the patient at once', () => {
  const patient = { id: 'p', ambulanceId: 'amb1', type: 'other', severity: 2, reason: null, by: 'driver1', at: '' };
  const { world } = startFoundPatient(graph, withPhone([0, 0.0005]), patient);
  assert.deepEqual([world.ambulances[0].status, world.emergencies[0].status], ['ON_SCENE', 'ON_SCENE']);
  assert.equal(run(world, 400).ambulances[0].status, 'ON_SCENE');
});

test('a silent phone gets no help from signals and blocks no junction', () => {
  const withSignals = {
    ...graph,
    junctions: {
      list: [{ id: 'J', name: 'J', phases: 2 }], byId: new Map([['J', { id: 'J', name: 'J' }]]),
      entries: new Map([['ab', { junctionId: 'J', phase: 1 }]]), byNode: new Map([['b', 'J']]),
    },
  };
  const steps = (world, seconds) => {
    const phases = new Set();
    for (let i = 0; i < seconds * 10; i++) {
      ({ world } = tick(withSignals, world));
      phases.add(world.signals[0].phase);
    }
    return { world, phases: phases.size, helped: world.signals[0].corridorFor };
  };
  const at = (position, nodeId) => {
    const start = createWorld(withSignals, { ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] });
    const world = startGps(withSignals, confirmAmbulance(start, 'amb1').world, 'amb1', position).world;
    return steps(createEmergency(withSignals, onDuty(world), { id: 'job', type: 'other', severity: 1, nodeId }).world, 1).world;
  };
  const silent = (world) => loseLocation(world, 'amb1').world;
  const shown = (world) => stateMessage(withSignals, world, {}).payload.ambulances[0];

  const before = at([0, 0.0005], 'c'); // 5 seconds before the junction
  assert.equal(steps(before, 60).helped, 'amb1');
  assert.equal(shown(before).priority, 'FULL');
  assert.equal(steps(silent(before), 60).helped, null);
  assert.deepEqual([shown(silent(before)).priority, shown(silent(before)).location, shown(silent(before)).free], ['LOST', 'LOST', false]);

  const inside = at([0.0001, 0.001], 'd');
  assert.equal(steps(inside, 200).phases, 1, 'the light waits until the junction is clear');
  assert.equal(steps(silent(inside), 200).phases, 2);
});

test('after a restart nobody goes back to work by accident', () => {
  const start = (state) => canDispatch(createWorld(graph, { ambulances: [{ id: 'a', code: 'AMB-1', nodeId: 'a', ...state }] }).ambulances[0]);
  assert.equal(start({ duty: 'OFF', mode: 'DEMO' }), false);
  assert.equal(start({ duty: 'ON', mode: 'GPS' }), false, 'until the phone sends a place');
  assert.equal(start({ duty: 'ON', mode: 'DEMO' }), true);
  assert.equal(start({}), true, 'ambulances saved before there was a duty');
});

test('over HTTP a driver sets up only the own ambulance, and no place is saved', async (t) => {
  const saved = [];
  const runner = createSimRunner({
    graph, onState() {}, onEvents() {}, onError: assert.fail,
    world: createWorld(graph, { ambulances: [{ id: 'amb1', code: 'AMB-1', nodeId: 'a' }, { id: 'amb2', code: 'AMB-2', nodeId: 'c' }], hospitals: [hospital] }),
  });
  const tokens = createTokens('x'.repeat(40));
  const server = createServer(createApp({
    graph, runner, tokens, allowedOrigins: [], pingDb: async () => {}, phoneStaleMs: 500,
    ambulances: { listActive: async () => [{ id: 'amb1', code: 'AMB-1', hospitalId: 'h1' }], update: async (id, changes) => { saved.push([id, changes]); } },
    hospitals: { listActive: async () => [hospital] },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const token = tokens.sign({ id: 'd', username: 'driver1', role: 'driver', ambulanceId: 'amb1' });
  const send = async (path, body, by = token) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/driver${path}`, {
      method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${by}` },
    });
    return response.status;
  };
  const own = () => runner.getWorld().ambulances[0];

  assert.equal(await send('/ambulance'), 200);
  assert.equal(await send('/duty', { onDuty: true }), 409);
  assert.equal(await send('/confirm', { ambulanceId: 'amb2' }), 400);
  assert.equal(await send('/confirm', {}, tokens.sign({ id: 'x', username: 'x', role: 'dispatcher' })), 403);
  assert.equal(await send('/confirm', {}), 204);
  for (const bad of [{ mode: 'FAST' }, { mode: 'GPS' }, { mode: 'GPS', position: [50, 50] }, { mode: 'GPS', position: 'here' }]) {
    assert.equal(await send('/location', bad), 400, JSON.stringify(bad));
  }
  assert.equal(await send('/location', { mode: 'GPS', position: [0, 0.0005] }), 204);
  assert.equal(await send('/duty', { onDuty: 'yes' }), 400);
  assert.equal(await send('/duty', { onDuty: true }), 204);
  assert.equal(await send('/location', { mode: 'GPS', position: [0, 0.0006] }), 204);
  assert.deepEqual([own().position, canDispatch(own())], [[0, 0.0006], true]);
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.equal(canDispatch(own()), false, 'silent for too long');
  assert.equal(await send('/location', { mode: 'GPS', position: [0, 0.0007] }), 204);
  assert.equal(canDispatch(own()), true, 'the phone is back');
  assert.equal(await send('/location/stop', {}), 204);
  assert.equal(canDispatch(own()), false);
  assert.deepEqual(saved, [
    ['amb1', { duty: 'OFF', mode: null }], ['amb1', { duty: 'OFF', mode: 'GPS' }], ['amb1', { duty: 'ON', mode: 'GPS' }],
  ]);
  assert.equal(runner.getWorld().ambulances[1].duty, 'SIMULATED');
});
