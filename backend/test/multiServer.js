// The whole server with many areas, but with storage in memory and made-up answers of OpenStreetMap.

import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { buildArea } from '../src/areas/buildArea.js';
import { boxAround, DEFAULT_AREA } from '../src/areas/geometry.js';
import { createAreaSystem } from '../src/areas/system.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createSessions } from '../src/auth/sessions.js';
import { createTokens } from '../src/auth/tokens.js';
import { startPlan } from '../src/core/plans.js';
import { createApp } from '../src/http/app.js';
import { createHub } from '../src/ws/hub.js';
import { DELHI, fakeOsm } from './fakeOsm.js';
import { memoryUsers, squareGraph } from './helpers.js';
import { memoryRegistrations, memoryRepos } from './memoryRepos.js';

const ORIGIN = 'http://test.local';

const WAIT_MS = 120_000; // by the clock: an arrival takes 22 to 40 s on Linux

export async function until(check, what = 'it') {
  const end = performance.now() + WAIT_MS;
  while (performance.now() < end) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  throw new Error(`${what} never happened`);
}

/** @param {object} [kept]  { repos, users, registrations, secret } of a server that was stopped: the new one goes on with them */
export async function startServer({ osm = fakeOsm(), config = {}, kept = {}, manager: managerOptions, app = {}, build, renewAgainMs, waitMs = [30] } = {}) {
  const repos = kept.repos ?? memoryRepos({
    ambulances: [{ id: 'home-ambulance', code: 'AMB-1', homeNodeId: 'a', duty: 'SIMULATED', mode: 'DEMO' }],
    hospitals: [{ id: 'home-hospital', name: 'Home', nodeId: 'c', position: [0.001, 0.001], specialties: ['general', 'trauma', 'cardiac'], totalBeds: 5, freeBeds: 5 }],
  });
  const password = 'a long password';
  const users = kept.users ?? memoryUsers([{ id: 'admin', username: 'admin', role: 'admin', passwordHash: await hashPassword(password) }]);
  const registrations = kept.registrations ?? memoryRegistrations();
  const secret = kept.secret ?? randomBytes(32).toString('hex');
  await repos.areas.ensureDefault({ id: DEFAULT_AREA, name: 'Home town', builtIn: true, centre: [0.0005, 0.0005], bbox: boxAround([0, 0], 1), roadCount: 4, signalCount: 0 });

  let hub = null;
  const problems = [];
  const system = createAreaSystem({
    repos, config: { simSpeed: 1, maxLiveAreas: 6, ...config }, getHub: () => hub, tell: (text) => problems.push(text), onError: (text) => problems.push(text),
    build: build ?? ((input) => buildArea(input, osm)), builtIn: { graph: squareGraph() }, waitMs, renewAgainMs, manager: { onError: (text) => problems.push(text), tryAgainMs: 50, ...managerOptions },
  });
  const { manager } = system;
  const sessions = createSessions({ tokens: createTokens(secret), onEnd: (id) => hub?.endSession(id) });
  const server = createServer(createApp({
    requestLog: { write() {} }, requestLimit: { max: 10_000, windowMs: 60_000 }, areas: manager, areaRecords: repos.areas, onRetry: system.queue.wake, mapHelp: { ...system.queue, roadBoxOf: system.roadBoxOf }, sessions, users, registrations,
    allowedOrigins: [ORIGIN], pingDb: async () => {}, onNewArea: system.queue.wake, reposOf: repos.of, ownAreas: { maxRadiusKm: 5 }, bookings: { find: repos.findBookingLink, secret }, bookingLimit: { max: 100, windowMs: 60_000 }, ...app,
  }));
  const busy = [];
  for (const area of await repos.areas.listAll()) {
    if ([...repos.of(area.id).emergencies.calls.values()].some(({ status }) => ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'].includes(status))) busy.push(area.id);
  }
  await system.start(busy);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  hub = createHub({
    server, allowedOrigins: [ORIGIN], verifyToken: sessions.verify, openArea: manager.open, getSnapshot: (id) => manager.get(id).getSnapshot(),
    ownerOf: (id, areaId) => manager.get(areaId)?.runner.getWorld().ambulances.find((item) => item.id === id)?.hospitalId ?? null,
    getRaceMessages: (raceId, id) => manager.get(id)?.getRaceMessages(raceId) ?? [],
  });
  await system.queue.start();

  const sockets = [];
  return {
    repos, users, registrations, secret, system, manager, sessions, problems, osm, port,
    kept: { repos, users, registrations, secret },
    /** @returns {Promise<{ status: number, body: any }>} */
    async send(method, path, { token, body, area, headers } = {}) {
      const res = await fetch(`http://127.0.0.1:${port}/api${path}`, {
        method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }), ...(area && { 'X-Area': area }), ...headers }, body: body && JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    },
    tokenOf: (user) => sessions.sign(user),
    /** A page with a live connection. `seen` gets every message. */
    async listen(token, area) {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { origin: ORIGIN });
      sockets.push(socket);
      const seen = [];
      socket.on('message', (data) => seen.push(JSON.parse(data)));
      socket.on('error', () => {});
      const closed = once(socket, 'close').then(([code]) => code);
      await once(socket, 'open');
      socket.send(JSON.stringify({ type: 'auth', payload: { token, ...(area && { area }) } }));
      await Promise.race([until(() => seen.some(({ type }) => ['auth.ok', 'error'].includes(type)), 'the answer'), closed]);
      return { seen, closed, socket, of: (type) => seen.filter((message) => message.type === type) };
    },
    async stop(options) {
      for (const socket of sockets) socket.terminate();
      hub.close();
      server.close();
      server.closeAllConnections();
      await system.stop(options);
    },
  };
}

/** A ready area with one hospital and its ambulances, without the registration. @returns {Promise<object>}  ids and tokens of its people */
export async function addArea(server, { name, centre = DELHI, radiusKm = 1, ambulanceCount = 2 }) {
  const id = server.repos.areas.newId();
  const own = server.repos.of(id);
  const hospital = await own.hospitals.create({ name, position: centre, specialties: ['general', 'trauma', 'cardiac'], totalBeds: 10, freeBeds: 10, plan: startPlan('trial', Date.now()), joinedAt: new Date().toISOString() });
  const ambulances = [];
  for (let i = 0; i < ambulanceCount; i++) ambulances.push(await own.ambulances.create({ code: `AMB-${i + 1}`, position: [centre[0] + 0.004 * (i + 1), centre[1]], hospitalId: hospital.id, duty: 'SIMULATED', mode: 'DEMO' }));
  await server.repos.areas.create({ id, hospitalId: hospital.id, name, centre, radiusKm, bbox: boxAround(centre, radiusKm) });
  server.system.queue.wake();
  await until(async () => (await server.repos.areas.findById(id)).status === 'READY', 'the map');
  const person = (role, more) => ({ id: `${role}-${id}`, username: `${role} of ${name}`, role, areaId: id, ...more });
  const people = {
    dispatcher: person('dispatcher'), ownDispatcher: { ...person('dispatcher', { hospitalId: hospital.id }), id: `own-${id}` },
    hospital: person('hospital', { hospitalId: hospital.id }), driver: person('driver', { ambulanceId: ambulances[0].id, hospitalId: hospital.id }),
  };
  server.users.list.push(...Object.values(people).map((user) => ({ ...user, passwordHash: 'x' })));
  return { id, hospital, ambulances, centre, tokens: Object.fromEntries(Object.entries(people).map(([key, user]) => [key, server.tokenOf(user)])) };
}
