import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addSample, positionAt } from '../src/map/interpolation.js';

const samples = [{ time: 0, position: [0, 0] }, { time: 200, position: [2, 4] }];

test('slides between two known positions', () => {
  assert.deepEqual(positionAt(samples, 100), [1, 2]);
});

test('never guesses beyond the known positions', () => {
  assert.deepEqual(positionAt(samples, -50), [0, 0]);
  assert.deepEqual(positionAt(samples, 900), [2, 4]);
  assert.equal(positionAt([], 0), null);
});

test('old samples are dropped', () => {
  assert.deepEqual(addSample(samples, { time: 2100, position: [9, 9] }).map((s) => s.time), [200, 2100]);
});
