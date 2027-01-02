// The database code on a real MongoDB. It needs one on this computer, so it is skipped without E2E_MONGODB_URI.
// GitHub runs it on every push. Every database it uses starts with goldenhour_test_ and is deleted afterwards.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { MongoClient } from 'mongodb';
import { requireTestDatabase } from '../../e2e/testDatabase.js';
import { makeBackup, restoreBackup } from '../src/db/backup.js';
import { DEFAULT_AREA } from '../src/areas/geometry.js';
import { ensureIndexes, UNIQUE_IN_AREA } from '../src/db/connect.js';
import { claimDatabase, lastBackupAt, noteBackup, pendingMigrations } from '../src/db/databaseKind.js';
import { createAreaGraphRepository } from '../src/db/repositories/areaGraphs.js';
import { createAreaRepository } from '../src/db/repositories/areas.js';
import { createEmergencyRepository, listBusyAreas } from '../src/db/repositories/emergencies.js';
import { shadowReport } from '../src/core/shadowReport.js';
import { createAnalyticsRepository } from '../src/db/repositories/races.js';
import { createLiveStateRepository } from '../src/db/repositories/liveState.js';
import { createAmbulanceRepository } from '../src/db/repositories/named.js';
import { createSignalRepository } from '../src/db/repositories/signals.js';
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

test('the migration gives old records the built-in area, deletes nothing and can run twice', { skip }, async () => {
  const old = client.db(`${name}_old`);
  await old.dropDatabase();
  try {
    const hour = { code: 'AMB-1', name: 'H', junctionId: 'J1', username: 'dispatcher', role: 'dispatcher', status: 'COMPLETED' };
    const names = ['ambulances', 'hospitals', 'signals', 'emergencies', 'races', 'auditLog', 'liveState', 'users'];
    for (const each of names) await old.collection(each).insertOne({ ...hour });
    await old.collection('users').insertOne({ username: 'admin', role: 'admin' });
    for (const [each, field] of UNIQUE_IN_AREA) await old.collection(each).createIndex({ [field]: 1 }, { unique: true });
    await assert.rejects(claimDatabase(old, { realOnly: false }), /migrat/i, 'the new server waits for it');
    for (let i = 0; i < 2; i++) {
      for (const { up } of pendingMigrations(1)) await up(old);
      await ensureIndexes(old);
    }
    for (const each of names) {
      const { _id, areaId, ...rest } = await old.collection(each).findOne({ role: 'dispatcher' });
      assert.deepEqual([areaId, rest], [DEFAULT_AREA, hour], each);
      assert.equal(await old.collection(each).countDocuments(), each === 'users' ? 2 : 1);
    }
    assert.equal((await old.collection('users').findOne({ role: 'admin' })).areaId, undefined);
    // The same names in another area are allowed now, and twice in one are still not.
    for (const [each, field] of UNIQUE_IN_AREA) {
      await old.collection(each).insertOne({ areaId: 'b', [field]: hour[field] });
      await assert.rejects(old.collection(each).insertOne({ areaId: 'b', [field]: hour[field] }), { code: 11000 });
    }
  } finally {
    await old.dropDatabase();
  }
});

test('repositories of one area do not see or change the records of another one', { skip }, async () => {
  const [a, b] = ['area-a', 'area-b'].map((id) => ({
    ambulances: createAmbulanceRepository(db, id), signals: createSignalRepository(db, id), calls: createEmergencyRepository(db, null, id), live: createLiveStateRepository(db, 'me', id),
  }));
  const ambulance = await a.ambulances.create({ code: 'AMB-1' });
  assert.ok(await b.ambulances.create({ code: 'AMB-1' }));
  assert.deepEqual((await a.ambulances.listActive()).map(({ id }) => id), [ambulance.id]);
  await b.ambulances.update(ambulance.id, { code: 'STOLEN' });
  assert.equal((await a.ambulances.listActive())[0].code, 'AMB-1');
  await Promise.all([a, b].map(({ signals }, i) => signals.upsertMany([{ junctionId: 'same', name: `N${i}`, timings: {} }])));
  await b.signals.setTimings('same', { green: [1] });
  assert.deepEqual([(await a.signals.list())[0].timings, (await b.signals.list())[0].timings], [{}, { green: [1] }]);
  const id = 'e'.repeat(24);
  await a.calls.save({ id, status: 'WAITING', times: {} }, 'run');
  assert.equal(await b.calls.findById(id), null);
  assert.deepEqual(await b.calls.listRecent({ limit: 10 }), []);
  assert.equal(await b.calls.interruptUnfinished([]), 0);
  assert.ok((await listBusyAreas(db)).includes('area-a'));
  for (const [{ live }, text] of [[a, 'A'], [b, 'B']]) { await live.claim(); await live.save({ state: text }); }
  assert.equal((await a.live.claim()).state, 'A');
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

test('areas: a map that waits or has failed can be taken before its time, but only by one', { skip }, async () => {
  const areas = createAreaRepository(db);
  await db.collection('areas').updateMany({ status: { $in: ['PENDING', 'FAILED'] } }, { $set: { status: 'READY', mapFormat: 9 } });
  const [late, failed, ready] = [areas.newId(), areas.newId(), areas.newId()];
  for (const id of [late, failed, ready]) await areas.create({ id, name: id, bbox: {} });
  await areas.update(late, { nextTryAt: new Date(Date.now() + 3600_000) });
  await areas.update(failed, { status: 'FAILED' });
  await areas.update(ready, { status: 'READY', mapFormat: 9 });
  const taken = await Promise.all([areas.takeWaiting([]), areas.takeWaiting([]), areas.takeWaiting([])]);
  assert.deepEqual(taken.filter(Boolean).map(({ id, status }) => `${id} ${status}`).sort(), [`${late} BUILDING`, `${failed} BUILDING`].sort());
  await areas.update(late, { status: 'FAILED' });
  assert.equal(await areas.takeWaiting([late]), null);
  await areas.update(late, { status: 'READY', mapFormat: 9 });
  await areas.update(failed, { status: 'READY', mapFormat: 9 });
});

test('areas: only maps of an older version are taken to be built again, one after the other, and a replaced file is gone', { skip }, async () => {
  const areas = createAreaRepository(db);
  const graphs = createAreaGraphRepository(db);
  const [old, fresh, waiting] = [areas.newId(), areas.newId(), areas.newId()];
  for (const id of [old, fresh, waiting]) await areas.create({ id, name: id, bbox: {} });
  await areas.update(old, { status: 'READY' }); // from before there were versions
  await areas.update(fresh, { status: 'READY', mapFormat: 9 });
  await areas.ensureDefault({ id: 'built-in', name: 'C', builtIn: true });
  await db.collection('areas').updateMany({ _id: { $nin: [old, fresh, waiting] } }, { $set: { mapFormat: 9 } });
  await areas.update('built-in', { mapFormat: 1 });
  const now = new Date();
  const later = new Date(now.getTime() + 60_000);
  assert.ok((await areas.nextOutdatedAt(9)) <= now);
  const taken = await Promise.all([areas.takeOutdated(9, now, later), areas.takeOutdated(9, now, later)]);
  assert.deepEqual(taken.filter(Boolean).map(({ id, status }) => [id, status]), [[old, 'READY']]);
  assert.deepEqual(await areas.nextOutdatedAt(9), later);
  await areas.update(old, { mapFormat: 9 });
  assert.equal(await areas.nextOutdatedAt(9), null);
  const file = await graphs.save(old, gzipSync('{"a":1}'));
  await graphs.remove(file);
  await assert.rejects(graphs.load(file));
});

test('areas: a map is lent to one browser only, the queue leaves it alone, and the code brings it back once', { skip }, async () => {
  const areas = createAreaRepository(db);
  await db.collection('areas').updateMany({}, { $set: { status: 'READY', mapFormat: 9, builtIn: true } });
  const [fresh, old] = [areas.newId(), areas.newId()];
  for (const id of [fresh, old]) await areas.create({ id, name: id, bbox: {} });
  await areas.update(old, { status: 'READY' });
  const now = new Date();
  const until = new Date(now.getTime() + 60_000);
  for (const [id, status] of [[fresh, 'BUILDING'], [old, 'READY']]) {
    const lent = await Promise.all(['a', 'b', 'c'].map((code) => areas.lend(id, code, 9, now, until)));
    const [{ takenBy }, ...more] = lent.filter(Boolean);
    assert.equal(more.length, 0);
    assert.deepEqual([await areas.takeNext(now), await areas.takeOutdated(9, now, until)], [null, id === fresh ? { ...await areas.findById(old) } : null], 'only the map that is not lent');
    if (id === fresh) await areas.update(old, { takenUntil: null });
    assert.equal(await areas.takeLent(id, 'wrong', 9, until), null);
    assert.equal(await areas.giveBack(id, 'wrong'), null);
    const back = await Promise.all([areas.takeLent(id, takenBy, 9, until), areas.takeLent(id, takenBy, 9, until)]);
    assert.deepEqual(back.filter(Boolean).map((area) => [area.status, area.takenBy]), [[status, null]]);
    await areas.update(id, { status: 'READY', mapFormat: 9 });
    assert.equal(await areas.lend(id, 'd', 9, now, until), null, 'a map that is ready is lent to nobody');
  }
  await areas.update(fresh, { status: 'FAILED', takenUntil: new Date(now.getTime() - 1) });
  assert.equal((await areas.lend(fresh, 'e', 9, now, until)).takenBy, 'e', 'a loan that is over');
  assert.equal((await areas.giveBack(fresh, 'e')).takenUntil, null);
  await db.collection('areas').deleteMany({ _id: { $in: [fresh, old] } });
});
