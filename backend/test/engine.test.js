import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BED_STAY_SECONDS } from '../src/core/beds.js';
import { createEmergency, createWorld, ON_SCENE_SECONDS, tick } from '../src/core/engine.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const SIDE_SECONDS = 11.12;
const setup = ({ ambulances = 1, freeBeds = 1 } = {}) => createWorld(graph, {
  ambulances: Array.from({ length: ambulances }, (_, i) => ({ id: `amb${i}`, code: `AMB-${i}`, nodeId: 'a' })),
  hospitals: [{ id: 'h1', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 5, freeBeds }],
});
const report = (world, id, { severity = 1, nodeId = 'b' } = {}) =>
  createEmergency(graph, world, { id, type: 'other', severity, nodeId }).world;
const run = (world, seconds) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    const result = tick(graph, world);
    world = result.world;
    events.push(...result.events);
  }
  return { world, events };
};
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 0.25, `${actual} is not close to ${expected}`);

test('a full trip goes through every state with the right times', () => {
  const { world, events } = run(report(setup(), 'e1'), 300);
  const updates = events.filter((e) => e.type === 'EMERGENCY_UPDATED').map((e) => e.emergency);
  assert.deepEqual(updates.map((e) => e.status), ['TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL', 'COMPLETED']);
  const { times, routes } = updates.at(-1);
  assert.equal(times.created, 0);
  near(times.assigned, 0.1);
  near(times.atPatient, SIDE_SECONDS); // a -> b
  near(times.leftScene - times.atPatient, ON_SCENE_SECONDS);
  near(times.atHospital - times.leftScene, 2 * SIDE_SECONDS); // b -> c -> d
  assert.deepEqual(routes.map((r) => r.edgeIds), [['ab'], ['bc', 'cd']]);
  const [ambulance] = world.ambulances;
  assert.equal(ambulance.status, 'AVAILABLE');
  assert.equal(ambulance.nodeId, 'd');
  assert.equal(world.emergencies.length, 0);
});

test('the ambulance can already be at the patient', () => {
  const { world } = run(report(setup(), 'e1', { nodeId: 'a' }), 0.2);
  assert.equal(world.ambulances[0].status, 'ON_SCENE');
});

test('when all ambulances are busy, the most severe waits least', () => {
  let world = run(report(setup({ freeBeds: 5 }), 'first'), 1).world;
  world = run(report(world, 'minor', { severity: 3 }), 1).world;
  world = report(world, 'critical', { severity: 1 });
  const { events } = run(world, 300);
  const assigned = events
    .filter((e) => e.type === 'EMERGENCY_UPDATED' && e.emergency.status === 'TO_PATIENT')
    .map((e) => e.emergency.id);
  assert.equal(assigned[0], 'critical');
});

test('one ambulance is never given two emergencies', () => {
  let world = report(report(report(setup({ ambulances: 2, freeBeds: 5 }), 'e1'), 'e2'), 'e3');
  world = run(world, 0.1).world;
  const used = world.emergencies.map((e) => e.ambulanceId).filter(Boolean);
  assert.equal(used.length, 2);
  assert.equal(new Set(used).size, 2);
  assert.equal(world.emergencies.filter((e) => e.status === 'WAITING').length, 1);
});

test('with no free bed the ambulance still goes, and waits until a bed opens', () => {
  let world = report(report(setup({ ambulances: 2, freeBeds: 1 }), 'e1'), 'e2');
  world = run(world, 300).world;
  assert.equal(world.hospitals[0].freeBeds, 0);
  assert.equal(world.emergencies.length, 1);
  assert.equal(world.emergencies[0].status, 'ON_SCENE'); // reached the patient, no bed yet
  world = run(world, BED_STAY_SECONDS).world;
  assert.equal(world.emergencies.length, 0);
});

test('beds are never negative and all come back in the end', () => {
  let world = setup({ ambulances: 3, freeBeds: 2 });
  for (let i = 0; i < 6; i++) world = report(world, `e${i}`, { severity: 1 + (i % 3) });
  for (let i = 0; i < 150_000 && (world.emergencies.length > 0 || world.hospitals[0].freeBeds < 2); i++) {
    world = tick(graph, world).world;
    assert.ok(world.hospitals[0].freeBeds >= 0);
  }
  assert.equal(world.emergencies.length, 0);
  assert.equal(world.hospitals[0].freeBeds, 2);
});

test('the same inputs always give the same world and events', () => {
  const play = () => run(report(run(report(setup({ ambulances: 2 }), 'e1'), 5).world, 'e2'), 200);
  assert.deepEqual(play(), play());
});

test('tick and createEmergency do not change the world they are given', () => {
  let world = report(setup(), 'e1');
  for (let i = 0; i < 2300; i++) {
    const before = structuredClone(world);
    const next = tick(graph, world).world;
    if (i % 50 === 0 || i < 3 || next.emergencies[0]?.status !== world.emergencies[0]?.status) {
      report(world, 'other');
      assert.deepEqual(world, before);
    }
    world = next;
  }
});

test('unknown nodes are rejected', () => {
  assert.throws(() => createWorld(graph, { ambulances: [{ id: '1', code: 'X', nodeId: 'zz' }] }), /unknown node/);
  assert.throws(() => report(setup(), 'e1', { nodeId: 'zz' }), /unknown node/);
});

function makeRunner(speed) {
  const sent = [];
  const events = [];
  const runner = createSimRunner({
    graph, world: setup(), speed,
    onState: (world) => sent.push(world),
    onEvents: (list) => events.push(...list),
    onError: assert.fail,
  });
  return { runner, sent, events };
}

test('10 ticks and 5 broadcasts per real second', () => {
  const { runner, sent } = makeRunner(1);
  for (let i = 0; i < 20; i++) runner.step(50);
  assert.equal(runner.getWorld().tick, 10);
  assert.equal(sent.length, 5);
});

test('10x speed gives exactly the same world and events as 1x', () => {
  const slow = makeRunner(1);
  const fast = makeRunner(10);
  for (const { runner } of [slow, fast]) runner.createEmergency({ id: 'e1', type: 'other', severity: 1, nodeId: 'b' });
  for (let i = 0; i < 5000; i++) slow.runner.step(50);
  for (let i = 0; i < 500; i++) fast.runner.step(50);
  assert.deepEqual(fast.runner.getWorld(), slow.runner.getWorld());
  assert.deepEqual(fast.events, slow.events);
});

test('pause stops time but still accepts emergencies; a freeze does not cause a rush', () => {
  const { runner, events } = makeRunner(1);
  runner.updateSettings({ paused: true });
  runner.createEmergency({ id: 'e1', type: 'other', severity: 1, nodeId: 'b' });
  runner.step(400);
  assert.equal(runner.getWorld().tick, 0);
  assert.equal(events[0].emergency.status, 'WAITING');
  runner.updateSettings({ paused: false });
  runner.step(60_000);
  assert.equal(runner.getWorld().tick, 5);
});
