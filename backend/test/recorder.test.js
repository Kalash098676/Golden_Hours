import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRecorder } from '../src/sim/recorder.js';

test('saves the newest version last and skips outdated ones', async () => {
  const saved = [];
  const recorder = createRecorder({ save: async (e) => { await null; saved.push(e.status); } });
  for (const status of ['WAITING', 'TO_PATIENT', 'ON_SCENE']) recorder.record({ id: 'e1', status });
  await recorder.stop();
  assert.deepEqual(saved, ['WAITING', 'ON_SCENE']);
});

test('a failed save is tried again and does not lose newer data', async () => {
  const saved = [];
  let failures = 1;
  const recorder = createRecorder({
    save: async (e) => {
      if (failures-- > 0) throw new Error('database down');
      saved.push(e.status);
    },
    retryMs: 5,
    onError: () => {},
  });
  recorder.record({ id: 'e1', status: 'WAITING' });
  recorder.record({ id: 'e1', status: 'TO_PATIENT' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(saved, ['TO_PATIENT']);
});

test('stop does not hang when the database never answers', async () => {
  const recorder = createRecorder({ save: () => new Promise(() => {}) });
  recorder.record({ id: 'e1' });
  await recorder.stop(20);
});
