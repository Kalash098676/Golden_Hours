import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, tick } from '../src/core/engine.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { LOOP, squareGraph } from './helpers.js';

const graph = squareGraph();
const fleet = [{ id: '1', code: 'AMB-1', patrolEdgeIds: LOOP }, { id: '2', code: 'AMB-2', nodeId: 'c' }];
const run = (count) => {
  let world = createWorld(graph, fleet);
  const events = [];
  for (let i = 0; i < count; i++) {
    const result = tick(graph, world);
    world = result.world;
    events.push(...result.events);
  }
  return { world, events };
};

test('the same inputs always give the same world', () => {
  assert.deepEqual(run(1234), run(1234));
});

test('tick does not change the world it was given', () => {
  const world = createWorld(graph, fleet);
  const before = structuredClone(world);
  tick(graph, world);
  assert.deepEqual(world, before);
});

test('the patrol loops and parked ambulances stay put', () => {
  const { world, events } = run(1000); // 100 s; one lap is about 44.5 s
  assert.equal(events.filter((e) => e.type === 'PATROL_LAP_FINISHED').length, 2);
  assert.deepEqual(world.ambulances[1].position, [0.001, 0.001]);
  assert.equal(world.simTime, 100);
});

test('unknown nodes and broken patrols are rejected', () => {
  assert.throws(() => createWorld(graph, [{ id: '1', code: 'X', nodeId: 'zz' }]), /unknown node/);
  assert.throws(() => createWorld(graph, [{ id: '1', code: 'X', patrolEdgeIds: ['ab', 'cd'] }]), /broken/);
  assert.throws(() => createWorld(graph, [{ id: '1', code: 'X', patrolEdgeIds: ['ab'] }]), /does not end/);
});

function makeRunner(speed) {
  const sent = [];
  const runner = createSimRunner({
    graph, world: createWorld(graph, fleet), speed, onState: (world) => sent.push(world), onError: assert.fail,
  });
  return { runner, sent };
}

test('10 ticks and 5 broadcasts per real second', () => {
  const { runner, sent } = makeRunner(1);
  for (let i = 0; i < 20; i++) runner.step(50);
  assert.equal(runner.getWorld().tick, 10);
  assert.equal(sent.length, 5);
});

test('10x speed reaches exactly the same world as 1x', () => {
  const slow = makeRunner(1).runner;
  const fast = makeRunner(10).runner;
  for (let i = 0; i < 1000; i++) slow.step(50);
  for (let i = 0; i < 100; i++) fast.step(50);
  assert.deepEqual(fast.getWorld(), slow.getWorld());
});

test('pause stops time, and a long freeze does not cause a rush of ticks', () => {
  const { runner } = makeRunner(1);
  runner.updateSettings({ paused: true });
  runner.step(400);
  assert.equal(runner.getWorld().tick, 0);
  runner.updateSettings({ paused: false });
  runner.step(60_000);
  assert.equal(runner.getWorld().tick, 5);
});
