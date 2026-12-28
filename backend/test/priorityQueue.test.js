import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng } from '../src/core/rng.js';
import { PriorityQueue } from '../src/core/routing/priorityQueue.js';

test('an empty queue gives undefined', () => {
  assert.equal(new PriorityQueue().pop(), undefined);
});

test('1000 random items come out sorted, even when pushes and pops are mixed', () => {
  const rng = createRng(1);
  const queue = new PriorityQueue();
  const expected = [];
  for (let i = 0; i < 1000; i++) {
    const value = rng.int(0, 200);
    queue.push(value, value);
    expected.push(value);
    if (i % 3 === 0) {
      expected.sort((a, b) => a - b);
      assert.equal(queue.pop(), expected.shift());
    }
  }
  expected.sort((a, b) => a - b);
  for (const value of expected) assert.equal(queue.pop(), value);
  assert.equal(queue.size, 0);
});

test('equal priorities leave in arrival order', () => {
  const queue = new PriorityQueue();
  for (const name of ['first', 'second', 'third']) queue.push(name, 5);
  assert.deepEqual([queue.pop(), queue.pop(), queue.pop()], ['first', 'second', 'third']);
});
