import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseAmbulance, chooseHospital, compareUrgency } from '../src/core/dispatch.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const hospital = (id, nodeId, specialties, freeBeds = 1) => ({ id, nodeId, specialties, freeBeds });

test('ambulances are compared by road time, not straight-line distance', () => {
  // Both are next to "a", but from "b" the one-way loop takes three sides.
  const fleet = [{ id: '1', nodeId: 'b', status: 'AVAILABLE' }, { id: '2', nodeId: 'd', status: 'AVAILABLE' }];
  assert.equal(chooseAmbulance(graph, fleet, 'a').id, '2');
});

test('busy ambulances are ignored', () => {
  const fleet = [{ id: '1', nodeId: 'b', status: 'AVAILABLE' }, { id: '2', nodeId: 'd', status: 'ON_SCENE' }];
  assert.equal(chooseAmbulance(graph, fleet, 'a').id, '1');
  assert.equal(chooseAmbulance(graph, [fleet[1]], 'a'), null);
});

test('a hospital needs the specialty and a free bed', () => {
  const list = [
    hospital('near-wrong', 'b', ['general']),
    hospital('near-full', 'b', ['trauma'], 0),
    hospital('far-right', 'd', ['trauma']),
  ];
  assert.equal(chooseHospital(graph, list, 'a', 'accident').id, 'far-right');
  assert.equal(chooseHospital(graph, list, 'a', 'stroke'), null);
});

test('ties are broken by id', () => {
  const list = [hospital('z', 'c', ['general']), hospital('m', 'c', ['general'])];
  assert.equal(chooseHospital(graph, list, 'a', 'other').id, 'm');
});

test('queue order: severity, then waiting time, then id', () => {
  const make = (id, severity, created) => ({ id, severity, times: { created } });
  const queue = [make('d', 2, 0), make('c', 1, 9), make('b', 1, 5), make('a', 1, 9)];
  assert.deepEqual(queue.sort(compareUrgency).map((e) => e.id), ['b', 'a', 'c', 'd']);
});
