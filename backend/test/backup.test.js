// A backup is only worth something if it can be read back.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { makeBackup, oldBackups, readBackup, restoreBackup } from '../src/db/backup.js';
import { fakeDb } from './fakeDb.js';

const PASSWORD = 'a long backup password';
const sample = () => ({
  meta: [{ _id: 'database', kind: 'real', version: 1 }],
  emergencies: [{ _id: new ObjectId('a'.repeat(24)), createdAt: new Date(5), place: { address: 'ZZFAKE House' }, times: { created: 1.5, assigned: null }, routes: [] }],
  users: [{ _id: new ObjectId('b'.repeat(24)), username: 'ä user' }],
  empty: [],
});

test('what comes back is exactly what was there, dates and ids too', async () => {
  const before = sample();
  const file = await makeBackup(fakeDb(sample()), PASSWORD);
  const target = fakeDb();
  const counts = await restoreBackup(target, file, PASSWORD);
  assert.deepEqual(counts, { emergencies: 1, meta: 1, users: 1 });
  const { empty, ...filled } = before;
  assert.deepEqual(target.data, filled);
  assert.ok(target.data.emergencies[0].createdAt instanceof Date);
});

test('the file is unreadable without the password', async () => {
  const file = await makeBackup(fakeDb(sample()), PASSWORD);
  assert.ok(!file.includes('ZZFAKE') && !file.includes('user'));
  assert.throws(() => readBackup(file, 'another long password'), /password/);
  await assert.rejects(makeBackup(fakeDb(sample()), 'short'), /12/);
});

test('a damaged or cut file restores nothing at all', async () => {
  const file = await makeBackup(fakeDb(sample()), PASSWORD);
  const changed = Buffer.from(file);
  changed[changed.length - 40] ^= 1;
  for (const broken of [changed, file.subarray(0, -20), Buffer.from('hello'), Buffer.alloc(0)]) {
    const target = fakeDb();
    await assert.rejects(restoreBackup(target, broken, PASSWORD));
    assert.deepEqual(target.data, {});
  }
});

test('it never writes into a database that holds something', async () => {
  const file = await makeBackup(fakeDb(sample()), PASSWORD);
  const target = fakeDb({ users: [{ _id: 1 }] });
  await assert.rejects(restoreBackup(target, file, PASSWORD), /not empty/);
  assert.deepEqual(target.data, { users: [{ _id: 1 }] });
});

test('only own files that are old enough are deleted', () => {
  const now = new Date('2027-02-01T00:00:00Z');
  const names = ['goldenhour-2026-12-01T00-00-00Z.backup', 'goldenhour-2027-01-31T00-00-00Z.backup', 'holiday-2020.jpg', 'goldenhour-notes.backup'];
  assert.deepEqual(oldBackups(names, 30, now), ['goldenhour-2026-12-01T00-00-00Z.backup']);
});
