// The real app, simulation and sockets, but storage in memory. Nothing is left after it stops.

import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { hashPassword } from '../backend/src/auth/passwords.js';
import { createSessions } from '../backend/src/auth/sessions.js';
import { createTokens } from '../backend/src/auth/tokens.js';
import { createWorld } from '../backend/src/core/engine.js';
import { createPlanner } from '../backend/src/core/redeploy.js';
import { buildSeedData } from '../backend/src/core/seedData.js';
import { createApp } from '../backend/src/http/app.js';
import { loadGraphWithPredictions, readDataFile } from '../backend/src/loadGraph.js';
import { createPhones } from '../backend/src/sim/phones.js';
import { createPriorityDesk, neededSignals } from '../backend/src/sim/priorityDesk.js';
import { createSimulatedController } from '../backend/src/sim/simulatedController.js';
import { createRaceRunner } from '../backend/src/sim/raceRunner.js';
import { createSimRunner } from '../backend/src/sim/simRunner.js';
import { eventMessage, publicResult, raceStateMessage, snapshotMessage, stateMessage } from '../backend/src/ws/messages.js';
import { createHub } from '../backend/src/ws/hub.js';
import { memoryNamed, memoryUsers } from '../backend/test/helpers.js';

const { PORT, ALLOWED_ORIGINS, E2E_ADMIN_PASSWORD, E2E_DRIVER_PASSWORD } = process.env;

const graph = await loadGraphWithPredictions();
const demand = await readDataFile('demand.json');
const seed = buildSeedData(graph, (await readDataFile('hospitals.json')).hospitals, 42);
const ambulances = memoryNamed('code', seed.ambulances.map((ambulance, i) => ({ ...ambulance, id: `a${i}`, duty: 'SIMULATED', mode: 'DEMO' })));
const hospitals = memoryNamed('name', seed.hospitals.map((hospital, i) => ({ ...hospital, id: `h${i}` })));
const driverHash = await hashPassword(E2E_DRIVER_PASSWORD);
const users = memoryUsers([
  { id: 'admin', username: 'admin', role: 'admin', passwordHash: await hashPassword(E2E_ADMIN_PASSWORD) },
  ...ambulances.list.map(({ id, code }) => ({ id: `driver-${id}`, username: code.replace('AMB-', 'driver'), role: 'driver', ambulanceId: id, passwordHash: driverHash })),
]);

// Like db/repositories/registrations.js
const requests = [];
const registrations = {
  create: async (fields) => { requests.push({ ...fields, id: `r${requests.length}`, status: 'PENDING' }); },
  findByCodeHash: async (hash) => requests.find(({ codeHash }) => codeHash === hash) ?? null,
  listPending: async () => requests.filter(({ status }) => status === 'PENDING').map(({ codeHash, passwordHash, ...rest }) => rest),
  async move(id, from, to, changes) {
    const request = requests.find((each) => each.id === id && each.status === from);
    return request ? { ...Object.assign(request, changes, { status: to }) } : null;
  },
};

// Like db/repositories/emergencies.js
const trips = new Map();
const assessed = (isWanted) => [...trips.values()].reverse().filter((trip) => trip.severityLog.length > 0 && isWanted(trip));
let lastId = 0;
const emergencies = {
  newId: () => (++lastId).toString(16).padStart(24, '0'),
  listRecent: async ({ limit, status }) => [...trips.values()].reverse().filter((trip) => !status || trip.status === status).slice(0, limit),
  findById: async (id) => trips.get(id) ?? null,
  listAssessed: async ({ hospitalId, ambulanceIds }) => assessed((trip) => trip.hospitalId === hospitalId || ambulanceIds.includes(trip.ambulanceId)),
  listArrived: async ({ hospitalId, limit }) => [...trips.values()].reverse().filter((trip) => trip.hospitalId === hospitalId && trip.status === 'COMPLETED').slice(0, limit).map((trip) => ({ ...trip, createdAt: new Date() })),
  listLogsBy: async ({ usernames }) => assessed(({ severityLog }) => severityLog.some(({ by }) => usernames.includes(by))),
};

// Like db/repositories/races.js
const count = (status) => [...trips.values()].filter((trip) => trip.status === status).length;
const analytics = {
  raceSummary: async () => ({ races: 0, averageSavedSeconds: null }),
  latestModel: async () => null,
  listTrips: async ({ from, to, limit }) => [...trips.values()].reverse().filter(({ createdAt }) => (!from || createdAt >= from) && createdAt < to).slice(0, limit),
  emergencyCounts: async () => ({ total: trips.size, completed: count('COMPLETED'), cancelled: count('CANCELLED'), interrupted: 0 }),
  tripSummary: async () => ({ trips: count('COMPLETED'), averageResponseSeconds: null, averageTotalSeconds: null, perHospital: [] }),
};

let hub;
const getSnapshot = () => snapshotMessage(graph, runner.getWorld(), runner.getSettings());
const runner = createSimRunner({
  graph,
  speed: 1,
  planner: createPlanner(graph, demand, { saved: await readDataFile('waitingSpots.json') }),
  world: createWorld(graph, {
    ambulances: ambulances.list.map(({ homeNodeId, ...ambulance }) => ({ ...ambulance, nodeId: homeNodeId })),
    hospitals: hospitals.list,
    signals: seed.signals,
  }),
  onState: (world) => hub.broadcast(stateMessage(graph, world, runner.getSettings())),
  onEvents(events) {
    for (const event of events) {
      if (event.type === 'EMERGENCY_UPDATED') {
        const { id } = event.emergency;
        trips.set(id, { createdAt: trips.get(id)?.createdAt ?? new Date(), runId: 'run', ...event.emergency });
      }
      hub.broadcast(event.type === 'FLEET_CHANGED' ? getSnapshot() : eventMessage(graph, event));
    }
  },
  onError(error) { throw error; },
});

// Like server.js, but a finished race is not saved.
const finishedRace = ({ id, info, race: { results: { normal, corridor } } }) => ({
  id, ...info, status: 'FINISHED', normal: publicResult(normal), corridor: publicResult(corridor),
  savedSeconds: Math.round((normal.totalSeconds - corridor.totalSeconds) * 10) / 10,
});
const raceRunner = createRaceRunner({
  graph,
  onUpdate: (entry) => hub.sendToRace(entry.id, raceStateMessage(graph, entry)),
  onFinish: (entry) => hub.sendToRace(entry.id, { type: 'race.finished', payload: finishedRace(entry) }),
  onError(error) { throw error; },
});
function getRaceMessages(id) {
  const entry = raceRunner.get(id);
  return entry ? [raceStateMessage(graph, entry)] : [];
}

// Like db/repositories/audit.js
const log = [];
const audit = {
  record: (entry) => { log.unshift({ id: log.length.toString(16).padStart(24, '0'), at: new Date(), ...entry }); },
  list: async ({ limit, before }) => log.slice(before ? log.findIndex(({ id }) => id === before) + 1 : 0).slice(0, limit),
};

const allowedOrigins = [ALLOWED_ORIGINS];
const sessions = createSessions({ tokens: createTokens(randomBytes(32).toString('hex')), onEnd: (id) => hub.endSession(id) });
const none = async () => [];
const priorityDesk = createPriorityDesk({
  controller: createSimulatedController({ getWorld: runner.getWorld, change: runner.change }),
  getNeeded: () => neededSignals(graph, runner.getWorld()),
  onChange: (requests) => hub?.broadcast({ type: 'priority.updated', payload: { requests } }),
});
setInterval(priorityDesk.check, 1000);
const server = createServer(createApp({
  graph, demand, runner, sessions, users, registrations, ambulances, hospitals, emergencies, audit, allowedOrigins,
  pingDb: async () => {},
  recordCongestion() {},
  phones: createPhones({ onChange: (phones) => hub?.broadcast({ type: 'phones.updated', payload: { phones } }) }),
  raceRunner,
  races: { listRecent: none },
  signals: { list: async () => seed.signals },
  decisions: { listRecent: none },
  priorityDesk,
  analytics,
  countClients: () => hub?.count() ?? 0,
}));
server.listen(Number(PORT), '127.0.0.1', () => {
  hub = createHub({ server, allowedOrigins, verifyToken: sessions.verify, getSnapshot, getRaceMessages });
  runner.start();
});
