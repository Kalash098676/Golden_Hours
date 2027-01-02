// The real app, areas, simulation and sockets, but storage in memory. Nothing is left after it stops.

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { buildArea } from '../backend/src/areas/buildArea.js';
import { DEFAULT_AREA } from '../backend/src/areas/geometry.js';
import { DownloadError } from '../backend/src/areas/osm.js';
import { createAreaSystem } from '../backend/src/areas/system.js';
import { hashPassword } from '../backend/src/auth/passwords.js';
import { createSessions } from '../backend/src/auth/sessions.js';
import { createTokens } from '../backend/src/auth/tokens.js';
import { buildSeedData } from '../backend/src/core/seedData.js';
import { createApp } from '../backend/src/http/app.js';
import { loadGraphWithPredictions, readDataFile } from '../backend/src/loadGraph.js';
import { createHub } from '../backend/src/ws/hub.js';
import { fakeOsm, MUMBAI } from '../backend/test/fakeOsm.js';
import { memoryUsers } from '../backend/test/helpers.js';
import { memoryRegistrations, memoryRepos } from '../backend/test/memoryRepos.js';

const { PORT, ALLOWED_ORIGINS, E2E_ADMIN_PASSWORD, E2E_DRIVER_PASSWORD } = process.env;

const graph = await loadGraphWithPredictions();
const seed = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
const ambulances = seed.ambulances.map((ambulance, i) => ({ ...ambulance, id: `a${i}`, duty: 'SIMULATED', mode: 'DEMO' }));
const repos = memoryRepos({ ambulances, hospitals: seed.hospitals.map((hospital, i) => ({ ...hospital, id: `h${i}` })), signals: seed.signals });
const driverHash = await hashPassword(E2E_DRIVER_PASSWORD);
const users = memoryUsers([
  { id: 'admin', username: 'admin', role: 'admin', passwordHash: await hashPassword(E2E_ADMIN_PASSWORD) },
  ...ambulances.map(({ id, code }) => ({ id: `driver-${id}`, username: code.replace('AMB-', 'driver'), role: 'driver', ambulanceId: id, passwordHash: driverHash })),
]);

const { meta: { bbox } } = await readDataFile('graph.json');
await repos.areas.ensureDefault({
  id: DEFAULT_AREA, name: 'Indiranagar, Bengaluru', builtIn: true, bbox, centre: [(bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2],
  roadCount: graph.edges.size, signalCount: seed.signals.length,
});
/** OpenStreetMap refuses this server in Mumbai, for maps.spec.js. */
async function build(input) {
  if (!input.roads && Math.abs(input.bbox.south - MUMBAI[0]) < 1) throw new DownloadError('All OpenStreetMap servers failed.');
  return buildArea(input, fakeOsm());
}
let hub = null;
const system = createAreaSystem({
  repos, config: { simSpeed: 1 }, getHub: () => hub, tell() {}, build, // no request leaves this computer
  builtIn: { graph, demand: await readDataFile('demand.json'), waitingSpots: await readDataFile('waitingSpots.json') },
});
const { manager } = system;

const allowedOrigins = [ALLOWED_ORIGINS];
const sessions = createSessions({ tokens: createTokens(randomBytes(32).toString('hex')), onEnd: (id) => hub.endSession(id) });
const server = createServer(createApp({
  areas: manager, areaRecords: repos.areas, onRetry: system.queue.wake, mapHelp: { ...system.queue, roadBoxOf: system.roadBoxOf }, onNewArea: system.queue.wake, reposOf: repos.of, ownAreas: { maxRadiusKm: 5 }, bookings: { find: repos.findBookingLink, secret: 'only for the test' }, sessions, users, registrations: memoryRegistrations(), allowedOrigins,
  pingDb: async () => {},
  countClients: () => hub?.count() ?? 0,
}));
await system.start();
server.listen(Number(PORT), '127.0.0.1', () => {
  hub = createHub({
    server, allowedOrigins, verifyToken: sessions.verify, openArea: manager.open,
    getSnapshot: (id) => manager.get(id).getSnapshot(), getRaceMessages: (raceId, id) => manager.get(id)?.getRaceMessages(raceId) ?? [],
  });
  system.queue.start();
});
