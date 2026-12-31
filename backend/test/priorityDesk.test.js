// Requests to a signal controller. The controllers here are made up, like the only one in the program.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { createPriorityDesk, neededSignals } from '../src/sim/priorityDesk.js';
import { createSimulatedController } from '../src/sim/simulatedController.js';
import { findNearestNode } from '../src/core/routing/graph.js';
import { loadGraph } from '../src/loadGraph.js';

const item = { ambulanceId: 'a', junctionId: 'j', emergencyId: 'e', phase: 0, etaSeconds: 20, severity: 1 };

function setUp({ send = () => ({ accepted: true }), cancel, observe = () => ({ decision: null }), ...options } = {}) {
  const state = { now: 0, needed: [item], sent: 0, observe, ended: [] };
  const controller = { kind: 'TEST', send: (request) => { state.sent += 1; return send(request); }, observe: (request) => state.observe(request), cancel };
  const desk = createPriorityDesk({ controller, getNeeded: () => state.needed, now: () => state.now, timeoutMs: 20, onEnd: (request) => state.ended.push(request), ...options });
  return { desk, state, at: () => desk.list()[0] };
}
const stepsOf = ({ steps }) => steps.map(({ state }) => state);

test('green is shown only when the controller reports green, and every step is written down', async () => {
  const { desk, state, at } = setUp();
  await desk.check();
  assert.equal(at().state, 'ACKNOWLEDGED');
  state.observe = () => ({ decision: 'APPROVED' }); // says yes, but nothing about the light
  await desk.check();
  assert.equal(at().state, 'APPROVED');
  state.observe = () => ({ decision: 'APPROVED', isGreen: true });
  await desk.check();
  assert.equal(at().state, 'ACTIVE');
  state.observe = () => ({ decision: 'APPROVED', isGreen: false }); // and it is taken back as soon as the light changes
  await desk.check();
  assert.equal(at().state, 'APPROVED');
  state.needed = [];
  await desk.check();
  assert.deepEqual(stepsOf(state.ended[0]), ['SENT', 'ACKNOWLEDGED', 'APPROVED', 'ACTIVE', 'APPROVED', 'PASSED']);
});

test('the same request is sent once, also when two arrive together', async () => {
  const { desk, state } = setUp();
  const results = await Promise.all([desk.request(item), desk.request(item), desk.check()]);
  assert.deepEqual([state.sent, results[0].isNew, results[1].isNew], [1, true, false]);
  assert.equal(desk.list().length, 1);
});

test('a silent or broken controller is offline, never green', async () => {
  for (const send of [() => new Promise(() => {}), () => { throw new Error('broken'); }, () => null]) {
    const { desk, at } = setUp({ send });
    await desk.check();
    assert.equal(at().state, 'OFFLINE');
  }
  const { desk, state, at } = setUp({ observe: () => ({ decision: 'APPROVED', isGreen: true }) });
  await desk.check();
  assert.equal(at().state, 'ACTIVE');
  state.observe = () => new Promise(() => {});
  await desk.check();
  assert.equal(at().state, 'OFFLINE', 'an old green is not kept');
  await desk.check();
  assert.equal(state.sent, 1, 'it is not asked again at once');
  state.now += 15_000;
  await desk.check();
  assert.equal(state.sent, 2);
});

test('rejected and expired', async () => {
  const refused = setUp({ send: () => ({ accepted: false, reason: 'NOT_ALLOWED' }) });
  await refused.desk.check();
  assert.deepEqual([refused.at().state, refused.at().reason], ['REJECTED', 'NOT_ALLOWED']);
  const unclear = setUp({ send: () => ({}) });
  await unclear.desk.check();
  assert.equal(unclear.at().state, 'REJECTED', 'an answer without a clear yes is no');
  const old = setUp({ lifeMs: 1000 });
  await old.desk.check();
  old.state.now = 1000;
  await old.desk.check();
  assert.equal(old.state.ended[0].state, 'EXPIRED');
});

test('without a controller, and for a signal that is not on the way, nothing is sent', async () => {
  const none = createPriorityDesk({ controller: null, getNeeded: () => [item] });
  await none.check();
  assert.deepEqual([none.kind, none.list()], [null, []]);
  await assert.rejects(none.request(item), { code: 'NO_CONTROLLER' });
  const { desk, state } = setUp();
  await assert.rejects(desk.request({ ambulanceId: 'a', junctionId: 'far' }), /does not need/);
  assert.equal(state.sent, 0);
});

test('a dispatcher cancels: only a confirmed cancel is one, and it is not asked again by itself', async () => {
  const { desk, state, at } = setUp({ cancel: () => ({ cancelled: true }) });
  await desk.check();
  await desk.cancel(at().id);
  assert.equal(at().state, 'CANCELLED');
  state.now += 60_000;
  await desk.check();
  assert.equal(state.sent, 1);
  await desk.request(item); // a person changes their mind
  assert.equal(state.sent, 2);
  await assert.rejects(desk.cancel('unknown'), /already ended/);
  const silent = setUp({ cancel: () => null });
  await silent.desk.check();
  await silent.desk.cancel(silent.at().id);
  assert.equal(silent.at().state, 'OFFLINE', 'nobody knows what the light does');
});

test('in the simulated city, cancelling gives the light back to its normal cycle', async () => {
  const graph = await loadGraph();
  const byLatitude = graph.junctions.list.toSorted((a, b) => a.position[0] - b.position[0]);
  const [from, to] = [byLatitude[0], byLatitude.at(-1)].map(({ position }) => findNearestNode(graph, position).node.id);
  let world = createEmergency(graph, createWorld(graph, {
    ambulances: [{ id: 'a', code: 'AMB-1', nodeId: from }], signals: graph.junctions.list.map(({ id }) => ({ junctionId: id })), corridor: { enabled: true, thresholdSeconds: 30 },
  }), { id: 'e', type: 'other', severity: 1, nodeId: to }).world;
  const desk = createPriorityDesk({
    controller: createSimulatedController({ getWorld: () => world, change: (make) => { ({ world } = make(world)); } }), getNeeded: () => neededSignals(graph, world),
  });
  const heldAt = (id) => world.signals.find(({ junctionId }) => junctionId === id).corridorFor;
  for (let i = 0; i < 1500 && !desk.list().some(({ state }) => state === 'ACTIVE'); i++) {
    world = tick(graph, world).world;
    await desk.check();
  }
  const { id, junctionId } = desk.list().find(({ state }) => state === 'ACTIVE');
  assert.equal(heldAt(junctionId), 'a');
  await desk.cancel(id);
  world = tick(graph, world).world;
  await desk.check();
  assert.equal(heldAt(junctionId), null);
  assert.equal(desk.list().some((request) => request.junctionId === junctionId && request.state === 'ACTIVE'), false);
  await desk.request({ ambulanceId: 'a', junctionId });
  world = tick(graph, world).world;
  assert.equal(heldAt(junctionId), 'a', 'asked again by a person');
});

test('in the simulated city: a critical call reaches green, a normal one asks for nothing, real ambulances never ask', async () => {
  const graph = await loadGraph();
  const junctions = graph.junctions.list;
  const byLatitude = junctions.toSorted((a, b) => a.position[0] - b.position[0]);
  const [from, to] = [byLatitude[0], byLatitude.at(-1)].map(({ position }) => findNearestNode(graph, position).node.id); // several signals on the way
  const start = createWorld(graph, {
    ambulances: [{ id: 'a', code: 'AMB-1', nodeId: from }],
    hospitals: [{ id: 'h', name: 'H', nodeId: from, specialties: ['general'], totalBeds: 5, freeBeds: 5 }],
    signals: junctions.map(({ id }) => ({ junctionId: id })),
    corridor: { enabled: true, thresholdSeconds: 30 },
  });
  const call = (severity) => createEmergency(graph, start, { id: 'e', type: 'other', severity, nodeId: to }).world;
  let world = call(1);
  const desk = createPriorityDesk({ controller: createSimulatedController({ getWorld: () => world }), getNeeded: () => neededSignals(graph, world) });
  const seen = new Set();
  let normal = call(3);
  for (let i = 0; i < 1500 && !seen.has('ACTIVE'); i++) {
    world = tick(graph, world).world;
    normal = tick(graph, normal).world;
    assert.deepEqual(neededSignals(graph, normal), []);
    if (i % 5 === 0) await desk.check();
    desk.list().forEach(({ state }) => seen.add(state));
  }
  assert.ok(seen.has('ACTIVE'), [...seen].join());
  assert.deepEqual(neededSignals(graph, { ...world, realTime: true }), []);
});
