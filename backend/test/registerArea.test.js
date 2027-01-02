// From the registration form to the first look at the own map, for a hospital in a city that nobody has prepared.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AreaError } from '../src/areas/osm.js';
import { DELHI, fakeOsm, MUMBAI } from './fakeOsm.js';
import { startServer, until } from './multiServer.js';

const form = (centre, more) => ({
  name: 'City Care', position: centre, radiusKm: 1.5, specialties: ['general', 'trauma', 'cardiac'], totalBeds: 20, password: 'drive-safely',
  ambulances: [[centre[0] + 0.004, centre[1]], centre], ...more,
});

async function start(t, options) {
  const server = await startServer(options);
  t.after(() => server.stop());
  const admin = server.tokenOf({ id: 'admin', username: 'admin', role: 'admin' });
  const statusOf = async (code) => (await server.send('POST', '/registrations/status', { body: { code } })).body;
  return {
    server, admin, statusOf,
    async register(body) {
      const { status, body: answer } = await server.send('POST', '/registrations', { body });
      assert.equal(status, 201, JSON.stringify(answer));
      return answer.code;
    },
    async approve() {
      const [request] = (await server.send('GET', '/registrations', { token: admin })).body;
      return server.send('POST', `/registrations/${request.id}/approve`, { token: admin, body: {} });
    },
  };
}

test('a hospital registers anywhere, is approved, and gets its own map without anybody changing code', async (t) => {
  const { server, admin, register, approve, statusOf } = await start(t);
  assert.deepEqual((await server.send('GET', '/registrations/options')).body, { ownArea: true, maxRadiusKm: 5, maxAmbulances: 5 });
  const code = await register(form(DELHI));
  assert.equal((await statusOf(code)).status, 'PENDING');
  assert.equal(server.osm.asked.length, 0, 'nothing is downloaded before the approval');
  const { status, body: { username } } = await approve();
  assert.equal(status, 200);
  const ready = await until(async () => { const answer = await statusOf(code); return answer.map.status === 'READY' && answer; });
  assert.ok(ready.map.signalCount > 3 && ready.map.roadCount > 50 && ready.map.error === null);

  const { body: { token } } = await server.send('POST', '/auth/login', { body: { username, password: 'drive-safely' } });
  const { body: area } = await server.send('GET', '/area', { token });
  assert.deepEqual([area.name, area.centre, area.radiusKm], ['City Care', DELHI, 1.5]);
  // It makes its own drivers, who belong to the same area.
  const [{ id: ambulanceId }] = await server.repos.of(area.id).ambulances.listActive();
  const { status: made, body: driver } = await server.send('POST', '/hospital/drivers', { token, body: { ambulanceId } });
  assert.equal(made, 201, JSON.stringify(driver));
  const login = await server.send('POST', '/auth/login', { body: { username: driver.username, password: driver.password } });
  assert.equal((await server.send('GET', '/area', { token: login.body.token })).body.id, area.id);
  assert.deepEqual((await server.send('GET', '/ambulances', { token: admin })).body.map(({ id }) => id), ['home-ambulance'], 'the built-in area stays as it was');
});

test('the same name is fine in another city, but not next door', async (t) => {
  const { server, register } = await start(t);
  await register(form(DELHI));
  assert.equal((await server.send('POST', '/registrations', { body: form([DELHI[0] + 0.01, DELHI[1]], { name: 'CITY care' }) })).status, 409);
  await register(form(MUMBAI));
});

test('wrong places and sizes are refused', async (t) => {
  const { server } = await start(t);
  for (const change of [{ radiusKm: 0.5 }, { radiusKm: 6 }, { radiusKm: '2' }, { radiusKm: undefined }, { position: [100, 0] }, { position: 'x' }, { ambulances: [MUMBAI] }, { ambulances: ['x'] }, { areaId: 'indiranagar' }]) {
    assert.equal((await server.send('POST', '/registrations', { body: form(DELHI, change) })).status, 400, JSON.stringify(change));
  }
});

test('a place without a road near it fails with a clear text, and an admin can start the map again', async (t) => {
  const { server, admin, register, approve, statusOf } = await start(t);
  const code = await register(form([DELHI[0] + 0.0035, DELHI[1] + 0.001], { ambulances: [[DELHI[0], DELHI[1]]] }));
  const { ask } = server.osm;
  server.osm.ask = async (...args) => { // only a street far away
    const answer = await (await ask(...args)).json();
    const far = answer.elements.filter(({ type, lat }) => type === 'way' || lat > DELHI[0] + 0.01);
    const left = new Set(far.map(({ id }) => id));
    return Response.json({ ...answer, elements: far.filter(({ type, nodes }) => type === 'node' || nodes.every((id) => left.has(id))) });
  };
  await approve();
  const failed = await until(async () => { const answer = await statusOf(code); return answer.map.status === 'FAILED' && answer; });
  assert.match(failed.map.error, /hospital is more than 300 m/i);
  const [, area] = (await server.send('GET', '/areas', { token: admin })).body;
  server.osm.ask = ask;
  assert.equal((await server.send('POST', `/areas/${area.id}/retry`, { token: admin })).status, 202);
  await until(async () => (await statusOf(code)).map.status === 'READY');
  assert.equal((await server.send('POST', `/areas/${area.id}/retry`, { token: admin })).status, 409);
});

test('a failed map tells its reason and does not stop the next one', async (t) => {
  const osm = fakeOsm();
  const { register, approve, statusOf } = await start(t, { osm: { ask: async (...args) => {
    if (args[1].body.get('data').includes('(28.')) throw new AreaError('OpenStreetMap has no roads here.');
    return osm.ask(...args);
  } } });
  const bad = await register(form(DELHI));
  await approve();
  const good = await register(form(MUMBAI));
  await approve();
  await until(async () => (await statusOf(good)).map.status === 'READY');
  // It is tried a few times first, because the servers of OpenStreetMap are often busy.
  const failed = await until(async () => { const answer = await statusOf(bad); return answer.map.status === 'FAILED' && answer; }, 'the end of the tries');
  assert.equal(failed.status, 'APPROVED');
  assert.ok(failed.map.error);
});
