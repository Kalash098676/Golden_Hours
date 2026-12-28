import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { RuleError } from '../src/core/errors.js';
import {
  addAmbulance, addHospital, moveAmbulance, removeAmbulance, removeHospital, updateHospital,
} from '../src/core/fleet.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = { id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 2, freeBeds: 2 };
const start = createWorld(graph, { ambulances: [{ id: 'a', code: 'AMB-1', nodeId: 'a' }], hospitals: [hospital] });
const busy = tick(graph, createEmergency(graph, start, { id: 'e', type: 'other', severity: 1, nodeId: 'b' }).world).world;

test('ambulances can be added, moved and removed while idle', () => {
  let { world } = addAmbulance(graph, start, { id: 'b', code: 'AMB-2', nodeId: 'c' });
  world = moveAmbulance(graph, world, 'b', 'd').world;
  assert.equal(world.ambulances[1].nodeId, 'd');
  assert.deepEqual(removeAmbulance(world, 'b').world.ambulances, start.ambulances);
});

test('a live trip cannot be broken', () => {
  assert.throws(() => removeAmbulance(busy, 'a'), RuleError);
  assert.throws(() => moveAmbulance(graph, busy, 'a', 'c'), RuleError);
  assert.throws(() => removeHospital(busy, 'h'), RuleError);
});

test('hospitals can be added, changed and removed', () => {
  let { world } = addHospital(graph, start, { ...hospital, id: 'h2', name: 'H2' });
  world = updateHospital(world, 'h2', { totalBeds: 9, freeBeds: 5 }).world;
  assert.equal(world.hospitals[1].freeBeds, 5);
  assert.throws(() => updateHospital(world, 'h2', { freeBeds: 10 }), RuleError);
  assert.equal(removeHospital(world, 'h2').world.hospitals.length, 1);
});
