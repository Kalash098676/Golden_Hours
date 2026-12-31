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

test('a caller learns whether the newest version is really saved', async () => {
  let finish;
  const recorder = createRecorder({ save: () => new Promise((resolve) => { finish = resolve; }) });
  assert.equal(await recorder.waitUntilSaved('unknown', 5), true, 'nothing is waiting');
  recorder.record({ id: 'e1', status: 'WAITING' });
  assert.equal(await recorder.waitUntilSaved('e1', 10), false, 'too slow');
  recorder.record({ id: 'e1', status: 'TO_PATIENT' });
  let answer = null;
  recorder.waitUntilSaved('e1', 1000).then((saved) => { answer = saved; });
  finish();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(answer, null, 'only the old version is saved');
  finish();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual([answer, recorder.isLate(0)], [true, false]);
});

test('a database that is down is noticed, also while it is tried again, and the warning ends', async () => {
  let down = true;
  const recorder = createRecorder({ save: async () => { if (down) throw new Error('down'); }, retryMs: 5, onError: () => {} });
  recorder.record({ id: 'e1' });
  assert.equal(recorder.isLate(1000), false, 'a normal save takes a moment');
  const waited = recorder.waitUntilSaved('e1', 1000);
  await new Promise((resolve) => setTimeout(resolve, 60));
  recorder.record({ id: 'e1', status: 'newer' });
  assert.equal(recorder.isLate(50), true, 'new versions and new attempts do not reset the time');
  down = false;
  assert.deepEqual([await waited, recorder.isLate(0)], [true, false]);
});
