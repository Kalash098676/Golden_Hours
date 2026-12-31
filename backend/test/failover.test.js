// The real server, twice, on a real MongoDB. One is killed in the middle of a trip. Skipped without E2E_MONGODB_URI, like
// realMongo.test.js. All patients are made up.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';
import { requireTestDatabase } from '../../e2e/testDatabase.js';
import { createTokens } from '../src/auth/tokens.js';
import { createEmergencyRepository, ReplacedError } from '../src/db/repositories/emergencies.js';
import { createUserRepository } from '../src/db/repositories/users.js';
import { createLeaseRepository } from '../src/db/repositories/lease.js';

const uri = process.env.E2E_MONGODB_URI;
const skip = uri ? false : 'no MongoDB on this computer';
const name = `goldenhour_test_${randomBytes(4).toString('hex')}`;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
let client, db;
before(async () => {
  if (skip) return;
  client = await new MongoClient(requireTestDatabase(uri), { serverSelectionTimeoutMS: 8000 }).connect();
  db = client.db(name);
});
after(async () => {
  if (skip) return;
  await db.dropDatabase();
  await client.close();
});

test('the lease belongs to one server, and the clock of the database counts', { skip }, async () => {
  const [a, b] = ['a', 'b'].map((owner) => createLeaseRepository(db, owner, 700));
  const taken = await Promise.all([a.take(), b.take()]);
  assert.deepEqual(taken.map((term) => term === null).sort(), [false, true]);
  const [leader, other] = taken[0] === null ? [b, a] : [a, b];
  assert.deepEqual([await leader.renew(1), await other.renew(1), await other.take()], [true, false, null]);
  await pause(900);
  assert.equal(await other.take(), 2);
  assert.equal(await leader.renew(1), false);
  await leader.release(1); // too late, it changes nothing
  assert.equal(await leader.take(), null);
  await other.release(2);
  assert.equal(await leader.take(), 3);
  await db.collection('serverLease').deleteMany({});
});

test('an old leader can no longer change a call, and its last new one is found', { skip }, async () => {
  const [old, next] = [1, 2].map((term) => createEmergencyRepository(db, term));
  const call = (id, more) => ({ id, status: 'TO_PATIENT', realTime: true, times: { created: 1000 }, ambulanceId: 'a1', ...more });
  const [first, late] = [old.newId(), old.newId()];
  await old.save(call(first), 'run');
  assert.deepEqual((await next.takeOverOpen()).map(({ id }) => id), [first]);
  await assert.rejects(old.save(call(first, { ambulanceId: 'a2' }), 'run'), ReplacedError);
  await next.save(call(first, { status: 'ON_SCENE' }), 'run');
  assert.deepEqual([(await next.findById(first)).status, (await next.findById(first)).ambulanceId], ['ON_SCENE', 'a1']);
  await old.save(call(late), 'run');
  assert.deepEqual((await next.takeOverOpen()).map(({ id }) => id), [late]);
  assert.deepEqual(await next.takeOverOpen(), []);
  await db.collection('emergencies').deleteMany({});
});

const freePort = () => new Promise((resolve) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

test('the leader dies during a trip, and the standby goes on with it', { skip, timeout: 100_000 }, async (t) => {
  const secret = randomBytes(32).toString('hex');
  const env = {
    PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, MONGODB_URI: uri, MONGODB_DB: name, JWT_SECRET: secret, HOST: '127.0.0.1', FLEET_MODE: 'real', SHADOW_MODE: 'off', STANDBY: 'on',
    SEED_ADMIN_PASSWORD: 'fake-admin-password', SEED_DISPATCHER_PASSWORD: 'fake-staff-password', SEED_DRIVER_PASSWORD: 'fake-driver-password',
  };
  const file = (path) => fileURLToPath(new URL(path, import.meta.url));
  await db.dropDatabase();
  execFileSync(process.execPath, [file('../scripts/seed.js')], { env });

  const running = [];
  t.after(() => running.forEach((each) => each.kill('SIGKILL')));
  async function run() {
    const port = await freePort();
    const server = spawn(process.execPath, [file('../src/server.js')], { env: { ...env, PORT: String(port) } });
    running.push(server);
    const state = { log: '' };
    for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => { state.log += data; });
    const until = async (text) => {
      for (let i = 0; i < 400 && !state.log.includes(text); i++) await pause(100);
      assert.ok(state.log.includes(text), `"${text}" is missing in:\n${state.log}`);
    };
    const ask = async (method, path, token, body) => {
      const response = await fetch(`http://127.0.0.1:${port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    return { server, until, ask };
  }

  const a = await run();
  await a.until('GoldenHour server:');
  const b = await run();
  await b.until('waits as its standby');

  const tokens = createTokens(secret);
  const users = await db.collection('users').find().toArray();
  const loginOf = (user) => tokens.sign({ id: String(user._id), username: user.username, role: user.role, ambulanceId: user.ambulanceId, version: user.version ?? 0 });
  // With real ambulances the seed makes only an admin, so this driver is added here.
  const [ambulance] = await db.collection('ambulances').find({ active: true }).toArray();
  const added = await createUserRepository(db).insert({ username: 'fake-driver', role: 'driver', ambulanceId: String(ambulance._id), passwordHash: 'x' });
  const driverUser = { ...added, _id: added.id };
  const [staff, driver] = [loginOf(users.find(({ role }) => role === 'admin')), loginOf(driverUser)];
  assert.equal((await b.ask('GET', '/ambulances', staff)).body.error.code, 'STANDBY');

  const position = [12.9784, 77.6408];
  let sequence = 0;
  const place = (server) => server.ask('POST', '/driver/location', driver, { mode: 'GPS', position, accuracy: 5, sequence: ++sequence, capturedAt: Date.now(), sentAt: Date.now() });
  const good = async (answer) => { const { status, body } = await answer; assert.ok(status < 300, JSON.stringify(body)); return body; };
  await good(a.ask('POST', '/driver/confirm', driver, {}));
  await good(place(a));
  await good(a.ask('POST', '/driver/duty', driver, { onDuty: true }));
  const { id, saved } = await good(a.ask('POST', '/emergencies', staff, { position: [12.9719, 77.6412], type: 'accident', severity: 1, requestKey: 'k'.repeat(20), address: 'ZZFAKE House' }));
  assert.equal(saved, true);
  const inDatabase = (query) => db.collection('emergencies').findOne({ _id: new ObjectId(id), ...query });
  const untilSaved = async (query) => { for (let i = 0; i < 100 && !(await inDatabase(query)); i++) await pause(50); return assert.ok(await inDatabase(query), JSON.stringify(query)); };
  await untilSaved({ ambulanceId: driverUser.ambulanceId, 'offer.at': { $exists: true } });
  await good(a.ask('POST', '/driver/answer', driver, { emergencyId: id, accept: true }));
  await untilSaved({ 'offer.acceptedBy': driverUser.username });

  a.server.kill('SIGKILL');
  const died = Date.now();
  await b.until('GoldenHour server:');
  t.diagnostic(`the standby led after ${((Date.now() - died) / 1000).toFixed(1)} s`);
  await b.until('Continued 1 open emergencies');

  await good(place(b));
  await good(b.ask('POST', '/driver/step', driver, { status: 'TO_PATIENT', emergencyId: id, agoSeconds: 12 }));
  await untilSaved({ status: 'ON_SCENE', term: 2 });
  const call = await inDatabase({});
  assert.deepEqual([call.ambulanceId, call.offer.acceptedBy, call.reassigned, call.place.address], [driverUser.ambulanceId, driverUser.username, undefined, 'ZZFAKE House']);
  const repeated = await b.ask('POST', '/emergencies', staff, { position: [12.9719, 77.6412], type: 'accident', severity: 1, requestKey: 'k'.repeat(20), address: 'ZZFAKE House' });
  assert.deepEqual([repeated.status, repeated.body.id], [200, id], 'the same request is still the same call');

  const c = await run(); // the host starts the dead one again
  await c.until('waits as its standby');
  assert.equal((await c.ask('POST', '/driver/step', driver, { status: 'ON_SCENE' })).status, 503);
});
