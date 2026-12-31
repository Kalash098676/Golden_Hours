// Two problems that nobody would notice by looking at the map: somebody guesses passwords, and nobody makes backups.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createTokens } from '../src/auth/tokens.js';
import { createWorld } from '../src/core/engine.js';
import { lastBackupAt, noteBackup } from '../src/db/databaseKind.js';
import { createApp } from '../src/http/app.js';
import { createMonitor, findProblems, MANY_LOGINS, remindAfter } from '../src/monitor.js';
import { fakeDb } from './fakeDb.js';
import { memoryUsers, squareGraph } from './helpers.js';

const graph = squareGraph();
const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-31T12:00:00Z');
const world = createWorld(graph, { ambulances: [], hospitals: [] });
const keys = (more) => [...findProblems({ world, realOnly: true, databaseOk: true, savingLate: false, errors: 0, now: NOW, ...more }).keys()];

test('many failed logins are a problem, a few are not', () => {
  assert.deepEqual(keys({ failedLogins: MANY_LOGINS - 1 }), []);
  assert.deepEqual(keys({ failedLogins: MANY_LOGINS }), ['logins']);
  assert.deepEqual(keys({ failedLogins: MANY_LOGINS, realOnly: false }), ['logins']);
});

test('a real server without a backup of the last 26 hours says so, the demo does not', () => {
  assert.deepEqual(keys({ backupAt: null }), ['backup']);
  assert.deepEqual(keys({ backupAt: new Date(NOW - 25 * HOUR) }), []);
  assert.deepEqual(keys({ backupAt: new Date(NOW - 27 * HOUR) }), ['backup']);
  assert.deepEqual(keys({ backupAt: undefined }), [], 'the database did not answer, which is another alert');
  assert.deepEqual(keys({ backupAt: null, realOnly: false }), []);
});

test('the backup is noted in the database without touching its mark', async () => {
  const db = fakeDb({ meta: [{ _id: 'database', kind: 'real' }] });
  assert.equal(await lastBackupAt(db), null);
  await noteBackup(db, new Date(NOW));
  assert.deepEqual(await lastBackupAt(db), new Date(NOW));
  assert.equal(db.data.meta.find(({ _id }) => _id === 'database').kind, 'real');
});

test('a missing backup is repeated once a day, not every 10 minutes', async () => {
  const sent = [];
  let now = 0;
  const monitor = createMonitor({ look: async () => new Map([['backup', 'B.'], ['saving', 'S.']]), send: async (text) => { sent.push(text); }, remindMs: remindAfter, now: () => now });
  for (const minutes of [0, 1, 11, 21]) { now = minutes * 60_000; await monitor.check(); }
  assert.equal(sent.filter((text) => text.endsWith('S.')).length, 3);
  assert.equal(sent.filter((text) => text.endsWith('B.')).length, 1);
  now = 25 * HOUR;
  await monitor.check();
  assert.equal(sent.filter((text) => text.endsWith('B.')).length, 2);
});

test('wrong passwords, wrong names and blocked tries are all counted, a right login is not', async (t) => {
  const { hashPassword } = await import('../src/auth/passwords.js');
  let failed = 0;
  const app = createApp({
    graph, runner: { getWorld: () => world }, tokens: createTokens('x'.repeat(40)), allowedOrigins: [], pingDb: async () => {}, onFailedLogin: () => { failed += 1; },
    users: memoryUsers([{ id: 'u', username: 'sam', role: 'dispatcher', passwordHash: await hashPassword('right-password') }]), registrations: {},
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const logIn = async (username, password) => (await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }),
  })).status;
  assert.equal(await logIn('sam', 'right-password'), 200);
  assert.equal(failed, 0);
  await Promise.all(Array.from({ length: 11 }, () => logIn('nobody', 'wrong')));
  assert.equal(await logIn('sam', 'wrong'), 401);
  assert.equal(failed, 12);
});
