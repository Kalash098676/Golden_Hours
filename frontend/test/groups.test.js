import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupNear } from '../src/map/groups.js';

const at = (id, x, y = 0) => ({ id, x, y });

test('markers that cover each other become one group, also through one in between', () => {
  assert.deepEqual(groupNear([at('a', 0), at('far', 200), at('c', 40), at('b', 20)], 26), [['a', 'b', 'c']]);
});

test('markers with enough space stay alone', () => {
  assert.deepEqual(groupNear([at('a', 0), at('b', 26), at('c', 0, 30)], 26), []);
  assert.deepEqual(groupNear([], 26), []);
});

test('every marker is in one group at most', () => {
  const points = Array.from({ length: 60 }, (_, i) => at(String(i), (i * 37) % 300, (i * 53) % 200));
  const ids = groupNear(points, 30).flat();
  assert.equal(new Set(ids).size, ids.length);
});
