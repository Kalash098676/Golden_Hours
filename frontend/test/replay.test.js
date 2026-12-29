import assert from 'node:assert/strict';
import { test } from 'node:test';
import { greenSince, lightAt, phaseAt, projector, trackPosition } from '../src/map/replay.js';

test('positions slide between seconds and stop at both ends', () => {
  const track = [[0, 0], [0, 10], [0, 20]];
  assert.deepEqual(trackPosition(track, 0), [0, 0]);
  assert.deepEqual(trackPosition(track, 1.5), [0, 5]);
  assert.deepEqual(trackPosition(track, 99), [0, 20]);
});

test('phases and lights use the newest change', () => {
  const phases = [{ kind: 'TO_PATIENT', from: 0, to: 5 }, { kind: 'RED', from: 5, to: 9 }];
  assert.deepEqual([0, 5, 9].map((seconds) => phaseAt(phases, seconds)), ['TO_PATIENT', 'RED', 'DONE']);
  const changes = [[0.1, 'red'], [4, 'green']];
  assert.deepEqual([0, 3.9, 4].map((seconds) => lightAt(changes, seconds)), ['red', 'red', 'green']);
});

test('the drawing fits its box, with north at the top', () => {
  const project = projector([[0, 0], [1, 1]], { x: 10, y: 20, width: 100, height: 200 });
  const [west, south] = project([0, 0]);
  const [east, north] = project([1, 1]);
  assert.deepEqual([Math.round(west), Math.round(east)], [10, 110]);
  assert.ok(north < south && north >= 20 && south <= 220);
});

test('a ripple starts only when a signal changes to green', () => {
  const changes = [[0, 'green'], [10, 'yellow'], [13, 'red'], [40, 'green']];
  assert.equal(greenSince(changes, 5), null); // green from the start
  assert.equal(greenSince(changes, 20), null);
  assert.equal(greenSince(changes, 43), 3);
});
