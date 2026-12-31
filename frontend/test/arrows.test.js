import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrowsAlong } from '../src/map/arrows.js';

test('arrows show the way of a route, at equal distances', () => {
  const [start, corner, end] = [[12.97, 77.64], [12.975, 77.64], [12.975, 77.645]]; // about 556 m north, then 542 m east
  const arrows = arrowsAlong([start, corner, end]);
  assert.deepEqual(arrows.map(({ angle }) => angle), [0, 0, 0, 90, 90]);
  assert.deepEqual(arrowsAlong([end, corner, start]).map(({ angle }) => angle), [270, 270, 270, 180, 180]);
  assert.deepEqual(arrowsAlong([start, start]), []);
});
