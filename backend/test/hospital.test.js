// The account of a hospital: only its own data, drivers with their own
// passwords, and demo plans that limit nothing but new ambulances.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, beforeEach, test } from 'node:test';
import { hashPassword } from '../src/auth/passwords.js';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { canDispatch, confirmAmbulance, releaseAmbulance, setDuty, useDemo } from '../src/core/duty.js';
import { createEmergency, createWorld, ON_SCENE_SECONDS, tick } from '../src/core/engine.js';
import { choosePlan, isExpired, PLANS, requirePlanRoom, startPlan } from '../src/core/plans.js';
import { newPassword } from '../src/http/accounts.js';
import { createApp } from '../src/http/app.js';
import { arrivedView, countAssessments, hospitalOverview, severityLogView } from '../src/http/hospitalView.js';
import { createSimRunner } from '../src/sim/simRunner.js';
import { memoryNamed, memoryUsers, squareGraph } from './helpers.js';

const DAY = 24 * 3600 * 1000;
const graph = squareGraph();
const hospitalAt = (id, nodeId) => ({ id, name: `Hospital ${id}`, nodeId, specialties: ['general'], totalBeds: 5, freeBeds: 5 });
const run = (world, seconds) => {
  for (let i = 0; i < seconds * 10; i++) ({ world } = tick(graph, world));
  return world;
};

let server, runner, saved, sessions, ended, asked, logs;
const login = {};
beforeEach(async () => {
  server?.close();
  const plan = startPlan('trial', Date.now());
  const joinedAt = new Date().toISOString();
  saved = {
    ambulances: memoryNamed('code', [
      { id: 'a1', code: 'AMB-1', homeNodeId: 'a', hospitalId: 'h1' }, { id: 'a2', code: 'AMB-2', homeNodeId: 'b', hospitalId: 'h2' },
    ]),
    hospitals: memoryNamed('name', [{ ...hospitalAt('h1', 'd'), plan, joinedAt }, { ...hospitalAt('h2', 'c'), plan, joinedAt }]),
    users: memoryUsers(),
  };
  runner = createSimRunner({
    graph, onState() {}, onEvents() {}, onError: assert.fail,
    world: createWorld(graph, {
      ambulances: saved.ambulances.list.map(({ id, code, homeNodeId, hospitalId }) => ({ id, code, nodeId: homeNodeId, hospitalId, duty: 'NEW' })),
      hospitals: [hospitalAt('h1', 'd'), hospitalAt('h2', 'c')],
    }),
  });
  ended = [];
  logs = [];
  sessions = createSessions({ tokens: createTokens('x'.repeat(40)), onEnd: (id) => ended.push(id) });
  for (const id of ['h1', 'h2']) login[id] = sessions.sign({ id: `account-${id}`, username: id, role: 'hospital', hospitalId: id });
  server = createServer(createApp({
    graph, runner, sessions, allowedOrigins: [], pingDb: async () => {}, ...saved,
    emergencies: { listAssessed: async (query) => { asked = query; return []; }, listArrived: async () => [], listLogsBy: async () => logs },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
after(() => server.close());

const send = async (method, path, body, token = login.h1) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
};
const addDriver = async (ambulanceId = 'a1', token = login.h1) => (await send('POST', '/hospital/drivers', { ambulanceId }, token)).body;
const logIn = (username, password) => send('POST', '/auth/login', { username, password }, null);
const account = async (token) => (await send('GET', '/hospital/account', undefined, token)).body;

test('a hospital sees its own ambulances and patients, and nothing of others', async () => {
  const { body } = await send('GET', '/hospital');
  assert.deepEqual(body.ambulances.map(({ code }) => code), ['AMB-1']);
  assert.ok(!JSON.stringify(body).includes('h2') && !JSON.stringify(body).includes('AMB-2'));
  await addDriver('a2', login.h2);
  const own = await account();
  assert.deepEqual(own.drivers, []);
  assert.ok(!JSON.stringify(own).includes('Hash'));
  assert.deepEqual([asked.hospitalId, asked.ambulanceIds, asked.since instanceof Date], ['h1', ['a1'], true]);
  assert.equal((await send('GET', '/emergencies')).status, 403);
});

test('incoming patients have a type, a severity and an arrival time', () => {
  const ambulances = [{ id: 'x', code: 'AMB-9', nodeId: 'a', hospitalId: 'h2' }];
  let world = createWorld(graph, { ambulances, hospitals: [hospitalAt('h1', 'd'), { ...hospitalAt('h2', 'c'), freeBeds: 0 }] });
  world = run(createEmergency(graph, world, { id: 'e', type: 'cardiac', severity: 1, nodeId: 'b' }).world, 1);
  assert.equal(world.emergencies[0].hospitalId, null, 'nobody can treat it');
  world = createWorld(graph, { ambulances, hospitals: [hospitalAt('h1', 'd')] });
  world = run(createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: 'b' }).world, 1);
  const seen = () => hospitalOverview(graph, world, 'h1').incoming[0];
  const promised = world.simTime + seen().arrivalSeconds;
  assert.deepEqual({ ...seen(), arrivalSeconds: 0 }, {
    id: 'e', type: 'other', severity: 1, status: 'TO_PATIENT', confirmed: false, arrivalSeconds: 0, ambulance: null,
  }, 'the ambulance of another hospital is not named');
  world = run(world, 60);
  assert.ok(Math.abs(world.simTime + seen().arrivalSeconds - promised) <= 1.5, 'on scene');
  world = run(world, ON_SCENE_SECONDS - 40);
  assert.ok(Math.abs(world.simTime + seen().arrivalSeconds - promised) <= 1.5, 'on the way');
  while (world.emergencies.length > 0) world = run(world, 1);
  assert.ok(Math.abs(world.simTime - promised) <= 2, 'the time was right');
  assert.equal(hospitalOverview(graph, world, 'nobody'), null);
});

test('the severity log hides who drives for others', () => {
  const entry = (at, by) => ({ from: 2, to: 1, reason: 'bleeding', by, at });
  const log = severityLogView([
    { id: 'e1', type: 'other', ambulanceId: 'a1', severityLog: [entry('2026-12-29T10:00', 'amb1-1'), entry('2026-12-29T12:00', 'amb1-1')] },
    { id: 'e2', type: 'stroke', ambulanceId: 'a2', severityLog: [entry('2026-12-29T11:00', 'amb2-1')] },
  ], [{ id: 'a1', code: 'AMB-1' }]);
  assert.deepEqual(log.map(({ at, ambulance, by }) => [at.slice(11), ambulance, by]), [
    ['12:00', 'AMB-1', 'amb1-1'], ['11:00', null, null], ['10:00', 'AMB-1', 'amb1-1'],
  ]);
});

test('each driver gets an own password, which is saved only as a hash', async () => {
  const [first, second] = [await addDriver(), await addDriver()];
  assert.deepEqual([first.username, second.username], ['amb1-1', 'amb1-2']);
  assert.notEqual(first.password, second.password);
  assert.ok(!JSON.stringify(saved.users.list).includes(first.password));
  const { body } = await logIn(first.username, first.password);
  assert.deepEqual(body.user, { username: 'amb1-1', role: 'driver', ambulanceId: 'a1' });
  assert.equal((await logIn(first.username, second.password)).status, 401);
  assert.equal((await send('GET', '/driver/ambulance', undefined, body.token)).body.hospitalName, 'Hospital h1');
  const passwords = new Set(Array.from({ length: 200 }, newPassword));
  assert.equal(passwords.size, 200);
  for (const password of passwords) assert.match(password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
});

test('a disabled driver is out at once, and the ambulance waits for the next one', async () => {
  const { username, password } = await addDriver();
  const { token } = (await logIn(username, password)).body;
  for (const [path, body] of [['confirm', {}], ['location', { mode: 'DEMO' }], ['duty', { onDuty: true }]]) {
    assert.equal((await send('POST', `/driver/${path}`, body, token)).status, 204);
  }
  const ambulance = () => runner.getWorld().ambulances[0];
  assert.equal(canDispatch(ambulance()), true);
  const [{ id }] = (await account()).drivers;
  assert.equal((await send('PATCH', `/hospital/drivers/${id}`, { disabled: true })).status, 204);
  assert.deepEqual(ended, [id]);
  assert.equal((await send('POST', '/driver/duty', { onDuty: true }, token)).status, 401);
  assert.equal((await logIn(username, password)).status, 401);
  assert.deepEqual([ambulance().duty, canDispatch(ambulance()), saved.ambulances.list[0].duty], ['NEW', false, 'NEW']);
  assert.equal((await send('PATCH', `/hospital/drivers/${id}`, { disabled: false })).status, 204);
  assert.equal((await logIn(username, password)).status, 200);
  assert.equal((await send('GET', '/driver/ambulance', undefined, token)).status, 401, 'the old login stays ended');
});

test('only a driver can stay logged in for a week, and that login also ends at once', async () => {
  const hoursLeft = (token) => (sessions.verify(token).expiresAt - Date.now()) / 3600_000;
  const { username, password } = await addDriver();
  const keepIn = (name, secret, keep = true) => send('POST', '/auth/login', { username: name, password: secret, keep }, null);
  const normal = (await logIn(username, password)).body;
  assert.deepEqual([normal.kept, Math.round(hoursLeft(normal.token))], [false, 8]);

  const { body: kept } = await keepIn(username, password);
  assert.deepEqual([kept.kept, Math.round(hoursLeft(kept.token))], [true, 7 * 24]);
  assert.equal((await keepIn(username, password, 'yes')).status, 400);
  const [driver] = (await account()).drivers;
  await send('PATCH', `/hospital/drivers/${driver.id}`, { disabled: true });
  assert.equal((await send('GET', '/driver/ambulance', undefined, kept.token)).status, 401);

  await send('PATCH', `/hospital/drivers/${driver.id}`, { disabled: false });
  assert.equal((await send('GET', '/driver/ambulance', undefined, kept.token)).status, 401, 'enabling does not bring it back');
  const { body: again } = await keepIn(username, password);
  await send('POST', `/hospital/drivers/${driver.id}/password`, {});
  assert.equal((await send('GET', '/driver/ambulance', undefined, again.token)).status, 401);

  await saved.users.insert({ username: 'boss', role: 'admin', passwordHash: await hashPassword('right-password') });
  const { body: admin } = await keepIn('boss', 'right-password');
  assert.deepEqual([admin.kept, Math.round(hoursLeft(admin.token))], [false, 8]);
});

test('a new password ends the old login', async () => {
  const { username, password } = await addDriver();
  const { token } = (await logIn(username, password)).body;
  const [{ id }] = (await account()).drivers;
  const { body } = await send('POST', `/hospital/drivers/${id}/password`, {});
  assert.notEqual(body.password, password);
  assert.equal((await send('GET', '/driver/ambulance', undefined, token)).status, 401);
  assert.equal((await logIn(username, password)).status, 401);
  assert.equal((await logIn(username, body.password)).status, 200);
});

test('an admin gives a hospital a new password, and the old logins end at once', async () => {
  const admin = sessions.sign({ id: 'boss', username: 'boss', role: 'admin' });
  await saved.users.insert({ username: 'hospital9', role: 'hospital', hospitalId: 'h1', disabled: true, passwordHash: 'old' });
  await saved.users.insert({ username: 'hospital1', role: 'hospital', hospitalId: 'h1', passwordHash: await hashPassword('first-password') });
  const { token } = (await logIn('hospital1', 'first-password')).body;
  const { status, body } = await send('POST', '/hospitals/h1/password', {}, admin);
  assert.deepEqual([status, body.username], [200, 'hospital1']);
  assert.ok(!JSON.stringify(saved.users.list).includes(body.password));
  assert.equal((await send('GET', '/hospital', undefined, token)).status, 401);
  assert.equal((await logIn('hospital1', 'first-password')).status, 401);
  assert.equal((await logIn('hospital1', body.password)).status, 200);
  assert.equal(saved.users.list[0].passwordHash, 'old', 'a disabled login stays as it was');
  assert.equal((await send('POST', '/hospitals/h2/password', {}, admin)).status, 404, 'no login');
  assert.equal((await send('POST', '/hospitals/gone/password', {}, admin)).status, 404);
  assert.equal((await send('POST', '/hospitals/h1/password', { password: 'my-own-choice' }, admin)).status, 400);
});

test('a hospital sees how often each of its drivers chose critical', async () => {
  const since = new Date('2026-12-01T00:00:00Z');
  const line = (by, to, at = '2026-12-10T10:00:00.000Z') => ({ by, to, at });
  const patients = [
    { severityLog: [line('one', 1), line('one', 3), line('one', 1)] }, // one patient, however often it changed
    { severityLog: [line('one', 3), line('two', 1)] },
    { severityLog: [line('one', 1, '2026-11-30T23:59:59.000Z'), line('one', 2)] }, // the choice of critical is too old
    { severityLog: [line('stranger', 1)] },
  ];
  assert.deepEqual([...countAssessments(patients, ['one', 'two', 'new'], since)], [
    ['one', { assessed: 3, critical: 1 }], ['two', { assessed: 1, critical: 1 }], ['new', { assessed: 0, critical: 0 }],
  ]);

  const { username } = await addDriver();
  logs = [{ severityLog: [line(username, 1, new Date().toISOString()), line('stranger', 1, new Date().toISOString())] }];
  const own = await account();
  assert.deepEqual([own.countedDays, own.drivers[0].assessed, own.drivers[0].critical], [30, 1, 1]);
  assert.ok(!JSON.stringify(own).includes('stranger'));
});

test('no hospital can touch the drivers or ambulances of another one', async () => {
  await addDriver('a2', login.h2);
  const [{ id }] = (await account(login.h2)).drivers;
  assert.equal((await send('PATCH', `/hospital/drivers/${id}`, { disabled: true })).status, 404);
  assert.equal((await send('POST', `/hospital/drivers/${id}/password`, {})).status, 404);
  assert.equal((await send('POST', '/hospital/drivers', { ambulanceId: 'a2' })).status, 404);
  assert.equal((await send('POST', '/hospital/drivers', { ambulanceId: 'a1', hospitalId: 'h2' })).status, 400);
  assert.equal((await send('PATCH', `/hospital/drivers/${id}`, { disabled: 'yes' })).status, 400);
  assert.equal(saved.users.list[0].disabled, undefined);
});

test('a plan has room for a number of ambulances, and the trial is used only once', () => {
  const now = Date.parse('2026-12-29T00:00:00Z');
  for (const [key, { ambulances, days }] of Object.entries(PLANS)) {
    const plan = startPlan(key, now);
    assert.doesNotThrow(() => requirePlanRoom(plan, ambulances - 1, now));
    assert.throws(() => requirePlanRoom(plan, ambulances, now), /room for/);
    assert.equal(isExpired(plan, now + days * DAY - 1), false);
    assert.throws(() => requirePlanRoom(plan, 0, now + days * DAY), /expired/);
  }
  assert.throws(() => choosePlan('trial', now), /only for new/);
  assert.equal(choosePlan('pro', now).key, 'pro');
});

test('an expired plan stops only new ambulances, never a trip or a login', async () => {
  const { username, password } = await addDriver();
  assert.equal((await send('POST', '/hospital/ambulances', { position: [0, 0] })).status, 201);
  const added = runner.getWorld().ambulances.at(-1);
  assert.deepEqual([added.hospitalId, added.duty], ['h1', 'NEW']);

  runner.change((world) => useDemo(graph, confirmAmbulance(world, 'a1').world, 'a1'));
  runner.change((world) => setDuty(world, 'a1', true));
  runner.createEmergency({ id: 'e', type: 'other', severity: 1, nodeId: 'b' });
  runner.step(200);
  await saved.hospitals.update('h1', { plan: startPlan('trial', Date.now() - 15 * DAY) });

  assert.equal((await account()).plan.expired, true);
  assert.equal((await send('POST', '/hospital/ambulances', { position: [0, 0] })).status, 409);
  const { body } = await logIn(username, password);
  assert.equal((await send('GET', '/driver/ambulance', undefined, body.token)).status, 200);
  assert.equal((await send('GET', '/hospital')).status, 200);
  assert.equal(run(runner.getWorld(), 400).ambulances[0].status, 'AVAILABLE');
  assert.equal(run(runner.getWorld(), 400).emergencies.length, 0, 'the trip was finished');

  assert.equal((await send('POST', '/hospital/plan', { plan: 'trial' })).status, 409);
  assert.equal((await send('POST', '/hospital/plan', { plan: 'constructor' })).status, 400);
  assert.equal((await send('POST', '/hospital/plan', { plan: 'basic' })).status, 204);
  assert.equal((await send('POST', '/hospital/ambulances', { position: [0, 0] })).status, 201);
});

test('two requests at once cannot get past the limit', async () => {
  for (let i = 0; i < 3; i++) await send('POST', '/hospital/ambulances', { position: [0, 0] });
  const both = await Promise.all([1, 2, 3].map(() => send('POST', '/hospital/ambulances', { position: [0, 0] })));
  assert.deepEqual(both.map(({ status }) => status).sort(), [201, 409, 409]);
  assert.equal(runner.getWorld().ambulances.filter(({ hospitalId }) => hospitalId === 'h1').length, PLANS.trial.ambulances);
  assert.equal((await saved.ambulances.listActive()).filter(({ hospitalId }) => hospitalId === 'h1').length, PLANS.trial.ambulances);
});

test('when a driver is disabled during a trip, the simulator finishes it', () => {
  let world = createWorld(graph, { ambulances: [{ id: 'a', code: 'AMB-1', nodeId: 'a', duty: 'ON', mode: 'DEMO' }], hospitals: [hospitalAt('h1', 'd')] });
  world = run(createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: 'b' }).world, 1);
  world = run(releaseAmbulance(world, 'a').world, 400);
  assert.deepEqual([world.emergencies.length, canDispatch(world.ambulances[0])], [0, false]);
});

test('a closed hospital can do nothing more', async () => {
  await saved.hospitals.update('h1', { active: false });
  assert.equal((await send('GET', '/hospital/account')).status, 410);
  assert.equal((await send('POST', '/hospital/drivers', { ambulanceId: 'a1' })).status, 410);
});

test('arrived patients are listed without the codes of other ambulances', () => {
  const trip = { type: 'other', severity: 2, times: { created: 5, atHospital: 305 }, createdAt: 'now' };
  assert.deepEqual(arrivedView([{ ...trip, id: 'e1', ambulanceId: 'own' }, { ...trip, id: 'e2', ambulanceId: 'x' }], [{ id: 'own', code: 'AMB-7' }]), [
    { id: 'e1', type: 'other', severity: 2, calledAt: 'now', ambulance: 'AMB-7', tripSeconds: 300 },
    { id: 'e2', type: 'other', severity: 2, calledAt: 'now', ambulance: null, tripSeconds: 300 },
  ]);
});
