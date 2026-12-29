import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTripWatcher, mayMoveMap } from '../src/map/autoView.js';
import { streetLabels } from '../src/map/streets.js';

const update = (id, status, times) => ({ type: 'emergency.updated', payload: { id, status, times } });

test('the map stays still for 5 seconds after the visitor moved it', () => {
  assert.equal(mayMoveMap(10_000, -Infinity), true);
  assert.equal(mayMoveMap(10_000, 5_001), false);
  assert.equal(mayMoveMap(10_000, 5_000), true);
});

test('a new trip is shown once, and only when the ambulance was sent at once', () => {
  const watch = createTripWatcher();
  assert.equal(watch(update('a', 'WAITING', { created: 5, assigned: null })), null);
  assert.equal(watch(update('a', 'TO_PATIENT', { created: 5, assigned: 5.1 })).id, 'a');
  assert.equal(watch(update('a', 'TO_PATIENT', { created: 5, assigned: 5.1 })), null); // a new route
  assert.equal(watch(update('b', 'TO_PATIENT', { created: 5, assigned: 90 })), null);
  watch({ type: 'snapshot', payload: {} });
  assert.equal(watch(update('a', 'TO_PATIENT', { created: 0, assigned: 0.1 })).id, 'a');
});

test('each main road gets one readable label on its longest piece', () => {
  const roads = [[[0, 0], [0, 1]], [[0, 1], [0, -4]], [[0, 0], [3, 0]], [[0, 0], [9, 9]]];
  const streets = [{ name: 'Long', main: true }, { name: 'Long', main: true }, { name: 'North', main: true }, { name: 'Lane', main: false }];
  const labels = streetLabels(roads, streets);
  assert.deepEqual(labels.map(({ name }) => name), ['Long', 'North']);
  assert.deepEqual(labels[0].position, [0, -1.5]);
  assert.ok(labels.every(({ angle }) => Math.abs(angle) <= 90));
});
