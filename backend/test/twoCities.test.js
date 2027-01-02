// The whole way of two hospitals in two cities at the same time: from the form to the arrival of a patient. Roads are made up.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { distanceMeters } from '../src/core/geo.js';
import { DELHI, fakeOsm, MUMBAI } from './fakeOsm.js';
import { addArea, startServer, until } from './multiServer.js';

const FAST = 20; // times faster than real time
const ANSWERS = { unconscious: false, notBreathing: false, chestPain: true, heavyBleeding: false };
const lengthOf = (path) => path.slice(1).reduce((sum, point, i) => sum + distanceMeters(path[i], point), 0);

async function start(t, options) {
  const server = await startServer(options);
  t.after(() => server.stop());
  return server;
}
const book = (server, code, position, more) => server.send('POST', '/booking', { body: { code, position, phone: '9876543210', type: 'cardiac', answers: ANSWERS, requestKey: randomBytes(12).toString('hex'), ...more } });
const track = async (server, code) => server.send('POST', '/booking/track', { body: { code } });

/** Registers a hospital and lets its driver go on duty. Everything goes through the same addresses as in the browser. */
async function join(server, name, centre) {
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  const { body: { code } } = await server.send('POST', '/registrations', { body: {
    name, position: centre, radiusKm: 1.5, specialties: ['general', 'trauma', 'cardiac'], totalBeds: 20, password: 'drive-safely', ambulances: [[centre[0] - 0.008, centre[1]], [centre[0] + 0.012, centre[1]]],
  } });
  const request = (await server.send('GET', '/registrations', { token: admin })).body.find(({ hospital }) => hospital.name === name);
  const { body: { username } } = await server.send('POST', `/registrations/${request.id}/approve`, { token: admin, body: {} });
  await until(async () => (await server.send('POST', '/registrations/status', { body: { code } })).body.map.status === 'READY', `the map of ${name}`);
  const hospital = (await server.send('POST', '/auth/login', { body: { username, password: 'drive-safely' } })).body.token;
  const { id: areaId } = (await server.send('GET', '/area', { token: hospital })).body;
  const drivers = [];
  for (const { id: ambulanceId } of await server.repos.of(areaId).ambulances.listActive()) {
    const { body: login } = await server.send('POST', '/hospital/drivers', { token: hospital, body: { ambulanceId } });
    const { body: { token } } = await server.send('POST', '/auth/login', { body: { username: login.username, password: login.password } });
    for (const [path, body] of [['confirm', {}], ['location', { mode: 'DEMO' }], ['duty', { onDuty: true }]]) {
      assert.equal((await server.send('POST', `/driver/${path}`, { token, body })).status, 204, path);
    }
    drivers.push({ token, ambulanceId });
  }
  const { body: { code: link } } = await server.send('GET', '/hospital/booking', { token: hospital });
  return { name, centre, areaId, admin, hospital, drivers, link };
}

/** Books, follows the trip on every page, and waits for the arrival. */
async function bringPatient(server, { name, centre, areaId, hospital, drivers, link }) {
  const world = () => server.manager.get(areaId).runner.getWorld();
  const pages = await Promise.all(drivers.map(({ token }) => server.listen(token)));
  const patient = [centre[0] + 0.0002, centre[1] - 0.0101];
  const { status, body: { code } } = await book(server, link, patient);
  assert.equal(status, 201);
  const call = await until(() => world().emergencies[0]?.ambulanceId && world().emergencies[0], 'an ambulance');
  assert.equal(call.severity, 1, 'chest pain is critical');
  assert.equal(call.ambulanceId, drivers[0].ambulanceId, 'the closest one by road');

  // The driver gets both parts of the way: to the patient, and from there to the hospital.
  const page = pages[0];
  const { toHospital, signals } = await until(() => page.of('trip.updated').find(({ payload }) => payload.toHospital)?.payload, 'the trip');
  const { route } = await until(() => page.of('route.updated').at(-1)?.payload, 'the route');
  assert.ok(distanceMeters(route.at(-1), patient) < 300 && distanceMeters(toHospital.path[0], route.at(-1)) < 1, 'the second part starts where the first one ends');
  assert.ok(distanceMeters(toHospital.path.at(-1), centre) < 300);
  assert.ok(Math.abs(lengthOf(toHospital.path) - toHospital.meters) < toHospital.meters * 0.02 + 5, 'measured along the road');
  assert.ok(toHospital.seconds > 0 && signals.length > 0);

  // The hospital sees the same trip, and the patient sees it get shorter.
  const { body: map } = await server.send('GET', '/hospital/map', { token: hospital });
  assert.deepEqual([map.hospital.name, map.trips.length, map.trips[0].emergencyId], [name, 1, call.id]);
  const first = (await track(server, code)).body;
  assert.equal(first.ambulance.source, 'SIMULATOR');
  assert.ok(Math.abs(first.ambulance.metersLeft - lengthOf(route)) < lengthOf(route), 'on the same road');

  const states = () => page.of('state').map(({ payload }) => payload);
  const ended = await until(async () => { const answer = await track(server, code); return answer.status !== 200 && answer; }, 'the arrival');
  assert.match(ended.body.error.message, /arrived at the hospital/);
  const lights = states().flatMap(({ ambulances }) => ambulances.flatMap((ambulance) => ambulance.lights ?? []));
  assert.ok(lights.some(([, , colour, held]) => colour === 'GREEN' && held), 'a signal ahead turned green for this ambulance');
  const meters = states().flatMap(({ ambulances }) => ambulances).filter(({ status: step }) => step === 'TO_PATIENT').map(({ metersLeft }) => metersLeft).filter((value) => value !== null);
  assert.ok(meters.length > 2 && meters.every((value, i) => i === 0 || value <= meters[i - 1] + 1), 'the distance goes down all the time');
  await until(() => world().signals.every(({ corridorFor }) => corridorFor === null), 'the signals go back to normal');
  await until(() => page.of('trip.updated').at(-1).payload.emergencyId === null, 'the trip leaves the map');
  const saved = server.repos.of(areaId).emergencies.calls.get(call.id);
  await until(() => server.repos.of(areaId).emergencies.calls.get(call.id).status === 'COMPLETED');
  assert.ok(saved && !JSON.stringify(server.repos.of(areaId).emergencies.calls.get(call.id)).includes('9876543210'));
  assert.ok(pages[1].of('trip.updated').length === 0, 'the other driver hears nothing of it');
  return { call, pages };
}

test('two hospitals in two cities: register, approve, build, book, assign, route, green light, arrival', async (t) => {
  const server = await start(t, { config: { simSpeed: FAST } });
  const delhi = await join(server, 'Delhi Care', DELHI);
  const mumbai = await join(server, 'Mumbai Care', MUMBAI);
  const [a, b] = await Promise.all([bringPatient(server, delhi), bringPatient(server, mumbai)]);
  // Neither heard anything of the other one.
  const seen = ({ pages }) => JSON.stringify(pages.map((page) => page.seen));
  assert.ok(!seen(a).includes(b.call.id) && !seen(b).includes(a.call.id));
  const [inDelhi, inMumbai] = [/\[28\.\d+,77\.\d+\]/, /\[(18|19)\.\d+,72\.\d+\]/]; // a place
  assert.ok(inDelhi.test(seen(a)) && !inMumbai.test(seen(a)), 'Delhi hears no place in Mumbai');
  assert.ok(inMumbai.test(seen(b)) && !inDelhi.test(seen(b)), 'Mumbai hears no place in Delhi');
  assert.equal(server.manager.get('indiranagar').runner.getWorld().emergencies.length, 0);
  assert.deepEqual(server.problems, []);

  // And nobody reaches the other one with its ids.
  const other = { token: delhi.hospital };
  for (const { ambulanceId } of mumbai.drivers) assert.equal((await server.send('POST', '/hospital/drivers', { ...other, body: { ambulanceId } })).status, 404);
  assert.equal((await server.send('GET', '/hospital/map', { ...other, area: mumbai.areaId })).body.hospital.name, 'Delhi Care');
  const { body: { code: link } } = await server.send('POST', '/hospital/booking', { ...other, body: {} });
  assert.notEqual(link, mumbai.link);
  assert.equal((await server.send('POST', '/booking/open', { body: { code: mumbai.link } })).body.hospitalName, 'Mumbai Care', 'the link of the other one stays');
});

test('a town without signals has a route and says that there are none', async (t) => {
  const server = await start(t, { osm: fakeOsm({ signals: false }) });
  const delhi = await addArea(server, { name: 'Delhi Care' });
  const page = await server.listen(delhi.tokens.driver);
  const { body: { code } } = await server.send('POST', '/hospital/booking', { token: delhi.tokens.hospital, body: {} });
  await book(server, code, [DELHI[0] - 0.004, DELHI[1]]);
  const { payload } = await until(() => page.of('trip.updated').find((message) => message.payload.toHospital));
  assert.deepEqual([payload.signals, payload.laterSignals], [[], []]);
});

test('the GPS of a phone moves the ambulance, leads to a new route off the road, and is never shown as live when it is old', async (t) => {
  const server = await start(t);
  const delhi = await addArea(server, { name: 'Delhi Care', ambulanceCount: 1 });
  const token = delhi.tokens.driver;
  const page = await server.listen(token);
  let sequence = 0;
  const share = async (position) => {
    const now = Date.now();
    const answer = await server.send('POST', '/driver/location', { token, body: { mode: 'GPS', position, accuracy: 8, sequence: sequence += 1, capturedAt: now, sentAt: now, speed: 10, heading: 180 } });
    assert.ok(answer.status < 300, JSON.stringify(answer.body));
    return !answer.body?.ignored;
  };
  const press = async (path, body) => assert.equal((await server.send('POST', `/driver/${path}`, { token, body })).status, 204, path);
  await press('confirm', {});
  await share([DELHI[0] + 0.0041, DELHI[1] - 0.001]);
  await press('duty', { onDuty: true });
  const { body: { code } } = await server.send('POST', '/hospital/booking', { token: delhi.tokens.hospital, body: {} });
  const { body: { code: link } } = await book(server, code, [DELHI[0] - 0.0059, DELHI[1] - 0.001]);
  const view = await until(async () => { const { body } = await track(server, link); return body.ambulance && body; });
  assert.equal(view.ambulance.source, 'GPS');
  const before = page.of('route.updated').length;
  // Another street. A phone that jumps is believed only after it stayed there.
  assert.equal(await share([DELHI[0] + 0.0001, DELHI[1] - 0.005]), false);
  await until(() => share([DELHI[0] + 0.0001, DELHI[1] - 0.005]), 'the phone is believed');
  await until(() => page.of('route.updated').length > before, 'a new route');
  assert.ok(distanceMeters(page.of('route.updated').at(-1).payload.route[0], [DELHI[0] + 0.0001, DELHI[1] - 0.005]) < 250, 'it starts where the phone is');
  const moved = (await track(server, link)).body.ambulance;
  assert.ok(moved.metersLeft > 0 && moved.ageSeconds < 20);

  assert.equal((await server.send('POST', '/driver/location/stop', { token, body: {} })).status, 204);
  const { ambulance } = await until(async () => { const { body } = await track(server, link); return body.ambulance.lost && body; });
  assert.deepEqual([ambulance.source, ambulance.position, ambulance.metersLeft, ambulance.etaSeconds, ambulance.route], ['GPS', null, null, null, null]);
});
