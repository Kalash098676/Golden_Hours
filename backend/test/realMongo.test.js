// The database code on a real MongoDB. It needs one on this computer, so it is skipped without E2E_MONGODB_URI.
// GitHub runs it on every push. Every database it uses starts with goldenhour_test_ and is deleted afterwards.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { MongoClient } from 'mongodb';
import { requireTestDatabase } from '../../e2e/testDatabase.js';
import { makeBackup, restoreBackup } from '../src/db/backup.js';
import { ensureIndexes } from '../src/db/connect.js';
import { claimDatabase, lastBackupAt, noteBackup } from '../src/db/databaseKind.js';
import { createAreaGraphRepository } from '../src/db/repositories/areaGraphs.js';
import { createAreaRepository } from '../src/db/repositories/areas.js';
import { createEmergencyRepository } from '../src/db/repositories/emergencies.js';
import { shadowReport } from '../src/core/shadowReport.js';
import { createAnalyticsRepository } from '../src/db/repositories/races.js';
import { createEndedLoginRepository } from '../src/db/repositories/endedLogins.js';
import { createUserRepository } from '../src/db/repositories/users.js';

const uri = process.env.E2E_MONGODB_URI;
const skip = uri ? false : 'no MongoDB on this computer';
const name = `goldenhour_test_${randomBytes(4).toString('hex')}`;
let client, db, copy;
before(async () => {
  if (skip) return;
  client = new MongoClient(requireTestDatabase(uri), { serverSelectionTimeoutMS: 8000 });
  [db, copy] = [client.db(name), client.db(`${name}_copy`)];
  await ensureIndexes(db);
});
after(async () => {
  if (skip) return;
  await Promise.all([db.dropDatabase(), copy.dropDatabase()]);
  await client.close();
});

test('areas: one map is taken at a time, and its file comes back the same', { skip }, async () => {
  const areas = createAreaRepository(db);
  const [first, second] = [areas.newId(), areas.newId()];
  await areas.create({ id: first, name: 'A', bbox: { south: 1, west: 2, north: 3, east: 4 } });
  await areas.create({ id: second, name: 'B', bbox: {} });
  const soon = new Date(Date.now() + 1000);
  const taken = await Promise.all([areas.takeNext(soon), areas.takeNext(soon), areas.takeNext(soon)]);
  assert.deepEqual(taken.filter(Boolean).map(({ id, status }) => [id, status]).sort(), [[first, 'BUILDING'], [second, 'BUILDING']].sort());
  assert.equal(await areas.nextTryAt(), null);
  await areas.releaseUnfinished();
  assert.ok((await areas.nextTryAt()) <= new Date());
  assert.equal((await areas.update(first, { status: 'READY' })).status, 'READY');
  assert.equal(await areas.move(first, 'FAILED', { status: 'PENDING' }), null);
  assert.equal((await areas.ensureDefault({ id: 'built-in', name: 'C' })).status, 'READY');
  const graphs = createAreaGraphRepository(db);
  const large = { text: randomBytes(600_000).toString('hex') }; // more than one piece of GridFS
  assert.deepEqual(await graphs.load(await graphs.save(first, gzipSync(JSON.stringify(large)))), large);
});

const call = (id, more) => ({
  id, type: 'other', severity: 1, status: 'COMPLETED', realTime: true, position: [12.97345, 77.64123], nodeId: 'n', pin: [12.9735, 77.6413], pinMeters: 20, place: { address: 'ZZFAKE House' },
  times: { created: 1000 }, routes: [{ edgeIds: ['a', 'b'], seconds: 60 }], severityLog: [], ...more,
});

test('old places of real patients are deleted, everything else stays', { skip }, async () => {
  const calls = createEmergencyRepository(db);
  const [old, open, simulated, recent] = Array.from({ length: 4 }, () => calls.newId());
  await calls.save(call(old), 'run');
  await calls.save(call(open, { status: 'TO_PATIENT' }), 'run');
  await calls.save(call(simulated, { realTime: undefined }), 'run');
  await calls.save(call(recent, { times: { created: Date.now() / 1000 } }), 'run');
  assert.equal(await calls.erasePatients({ before: new Date(Date.now() - 86_400_000) }), 1);
  const erased = await calls.findById(old);
  assert.deepEqual([erased.place, erased.pin, erased.nodeId, erased.position, erased.routes], [undefined, undefined, undefined, [12.97, 77.64], [{ edgeIds: [], seconds: 60 }]]);
  for (const id of [open, simulated, recent]) assert.equal((await calls.findById(id)).place.address, 'ZZFAKE House');
  assert.equal(await calls.erasePatient(open), false);
  assert.equal(await calls.erasePatient(recent), true);
  assert.equal((await calls.findById(recent)).place, undefined);
});

test('logins: a code counts once, and a reset removes the secret', { skip }, async () => {
  const users = createUserRepository(db);
  const { id } = await users.insert({ username: 'test', role: 'admin', passwordHash: 'x' });
  assert.equal((await users.setTwoFactor(id, { secret: 'sealed', lastStep: 5 })).twoFactor, true);
  assert.deepEqual([await users.useStep(id, 5), await users.useStep(id, 6), await users.useStep(id, 6)], [false, true, false]);
  assert.ok(!JSON.stringify(await users.listAll()).includes('sealed'));
  await users.setTwoFactor(id, null);
  assert.equal((await users.findByUsername('test')).twoFactor, undefined);
  assert.deepEqual(await users.tokenVersions(), [[id, 2]]);
  const ended = createEndedLoginRepository(db);
  await ended.save({ id: 'login', until: new Date(Date.now() + 60_000) });
  assert.equal((await ended.list())[0].id, 'login');
});

test('a backup comes back complete in a new database, and the demo cannot use it', { skip }, async () => {
  await db.collection('emergencies').deleteMany({ realTime: { $ne: true } });
  await claimDatabase(db, { realOnly: true });
  const file = await makeBackup(db, 'a long test password');
  assert.equal(await lastBackupAt(copy), null);
  await restoreBackup(copy, file, 'a long test password');
  for (const { name: collection } of await db.listCollections().toArray()) {
    const read = (source) => source.collection(collection).find().sort({ _id: 1 }).toArray();
    assert.deepEqual(await read(copy), await read(db), collection);
  }
  const at = new Date();
  await noteBackup(copy, at);
  assert.deepEqual(await lastBackupAt(copy), at);
  await assert.rejects(claimDatabase(copy, { realOnly: false }), /real/);
  await assert.rejects(restoreBackup(copy, file, 'a long test password'), /not empty/);
});

test('the report of the shadow pilot gets every field it counts', { skip }, async () => {
  const time = Date.now() / 1000;
  await createEmergencyRepository(db).save({
    ...call(createEmergencyRepository(db).newId()), severity: 1, status: 'COMPLETED', suggestion: { ambulance: { id: 'a' } }, decision: { ambulance: { id: 'a', same: true, late: false } },
    times: { created: time, assigned: time, atPatient: time + 360 }, routes: [{ leg: 'TO_PATIENT', edgeIds: [], seconds: 300 }],
  }, 'run');
  const calls = await createAnalyticsRepository(db).listShadowCalls({ from: new Date(Date.now() - 3600_000), to: new Date(Date.now() + 3600_000), limit: 10 });
  const [critical] = shadowReport({ calls, missed: [] }).bySeverity;
  assert.deepEqual([critical.calls, critical.trips, critical.medianSize, critical.share], [1, 1, 60, 1]);
});
