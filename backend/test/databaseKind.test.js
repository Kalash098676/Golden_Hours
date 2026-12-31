// Real calls and the demo never share a database, and an older program never writes into a newer one.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimDatabase, decideKind, pendingMigrations } from '../src/db/databaseKind.js';
import { fakeDb } from './fakeDb.js';

const none = { marker: null, simulatedCalls: 0, realCalls: 0, simulatedAmbulances: 0 };

test('a marked database accepts only its own kind', () => {
  assert.match(decideKind({ ...none, marker: { kind: 'simulation' } }, true).refuse, /demo/);
  assert.match(decideKind({ ...none, marker: { kind: 'real' } }, false).refuse, /real/);
  assert.deepEqual(decideKind({ ...none, marker: { kind: 'real' } }, true), { kind: 'real' });
});

test('a real server refuses a database with simulated ambulances or calls', () => {
  assert.match(decideKind({ ...none, simulatedAmbulances: 6 }, true).refuse, /simulated/);
  assert.match(decideKind({ ...none, simulatedCalls: 1 }, true).refuse, /simulated/);
  assert.deepEqual(decideKind(none, true), { kind: 'real' });
});

test('the demo that runs today keeps starting, whatever is in its database', () => {
  assert.deepEqual(decideKind({ ...none, simulatedCalls: 900, simulatedAmbulances: 6 }, false), { kind: 'simulation' });
  const mixed = decideKind({ ...none, realCalls: 2 }, false);
  assert.equal(mixed.kind, 'simulation');
  assert.match(mixed.warn, /real/);
});

test('the mark is written once, and refused by the other kind afterwards', async () => {
  const db = fakeDb({ ambulances: [{ _id: 1, active: true, duty: 'NEW' }] });
  await claimDatabase(db, { realOnly: true });
  assert.equal(db.data.meta[0].kind, 'real');
  await claimDatabase(db, { realOnly: true });
  await assert.rejects(claimDatabase(db, { realOnly: false }), /real/);
  assert.equal(db.data.meta.length, 1);
});

test('a database from a newer program is refused, and open changes are named', async () => {
  const db = fakeDb({ meta: [{ _id: 'database', kind: 'simulation', version: 99 }] });
  await assert.rejects(claimDatabase(db, { realOnly: false }), /newer/);
  const list = [{ version: 1, name: 'one' }, { version: 2, name: 'two' }];
  assert.deepEqual(pendingMigrations(1, list).map(({ name }) => name), ['two']);
  assert.deepEqual(pendingMigrations(2, list), []);
});
