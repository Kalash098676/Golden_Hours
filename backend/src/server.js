// Starts everything: settings, database, the areas, HTTP and WebSocket. What one area needs is in areas/runtime.js.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { countRoads } from './areas/buildArea.js';
import { buildInWorker } from './areas/buildInWorker.js';
import { DEFAULT_AREA } from './areas/geometry.js';
import { serversWith } from './areas/osm.js';
import { createAreaSystem } from './areas/system.js';
import { createSessions } from './auth/sessions.js';
import { createVault } from './auth/twoFactor.js';
import { claimDatabase, giveAreas, lastBackupAt } from './db/databaseKind.js';
import { createEndedLoginRepository } from './db/repositories/endedLogins.js';
import { createTokens } from './auth/tokens.js';
import { readConfig } from './config.js';
import { adoptCalls } from './core/restore.js';
import { connectDb, ensureIndexes } from './db/connect.js';
import { createAreaGraphRepository } from './db/repositories/areaGraphs.js';
import { createAreaRepository } from './db/repositories/areas.js';
import { createAuditRepository } from './db/repositories/audit.js';
import { createBookingLinkRepository } from './db/repositories/bookingLinks.js';
import { createEmergencyRepository, listBusyAreas } from './db/repositories/emergencies.js';
import { createLeaseRepository } from './db/repositories/lease.js';
import { createPushSubscriptionRepository } from './db/repositories/pushSubscriptions.js';
import { createAmbulanceRepository, createHospitalRepository } from './db/repositories/named.js';
import { createAnalyticsRepository, createRaceRepository } from './db/repositories/races.js';
import { createLiveStateRepository } from './db/repositories/liveState.js';
import { createMissedCallRepository } from './db/repositories/missedCalls.js';
import { createRegistrationRepository } from './db/repositories/registrations.js';
import { createDecisionRepository, createSignalRepository } from './db/repositories/signals.js';
import { createCongestionRepository, createPredictionRepository } from './db/repositories/traffic.js';
import { createUserRepository } from './db/repositories/users.js';
import { createApp } from './http/app.js';
import { createPriorityRequestRepository } from './db/repositories/priorityRequests.js';
import { createStandbyApp } from './http/standby.js';
import { loadGraph, readDataFile } from './loadGraph.js';
import { createErrorCounter, createMonitor, createSender, findProblems, remindAfter } from './monitor.js';
import { describeError, logLine } from './http/requestLog.js';
import { ownerIn } from './http/scope.js';
import { createRecorder } from './sim/recorder.js';
import { createCrewAlerts } from './sim/crewAlerts.js';
import { createLeadership, LEASE_MS } from './sim/leadership.js';
import { createPush, publicPushKey } from './sim/push.js';
import { createSms } from './sim/sms.js';
import { createHub } from './ws/hub.js';

/** Everything that is saved about one area. None of these can read or change another one. */
const reposFor = (db, { owner, term }) => (areaId) => ({
  ambulances: createAmbulanceRepository(db, areaId),
  hospitals: createHospitalRepository(db, areaId),
  signals: createSignalRepository(db, areaId),
  emergencies: createEmergencyRepository(db, term, areaId),
  liveState: createLiveStateRepository(db, owner, areaId),
  decisionsOf: (runId) => createDecisionRepository(db, runId, areaId),
  congestionOf: (runId) => createCongestionRepository(db, runId, areaId),
  races: createRaceRepository(db, areaId),
  analytics: createAnalyticsRepository(db, areaId),
  missedCalls: createMissedCallRepository(db, areaId),
  priorityLog: createPriorityRequestRepository(db, areaId),
  audit: createAuditRepository(db, areaId),
});

async function main() {
  const config = readConfig();
  const { client, db } = await connectDb(config);
  try {
    await claimDatabase(db, config); // before anything else is written
  } catch (error) {
    await client.close();
    throw error;
  }
  await giveAreas(db); // also what the version before this one still saved after the migration
  await ensureIndexes(db);

  // With a standby, this server waits here until no other one leads. Everything below reads and decides.
  let handle = null;
  let onReplaced = () => {};
  const server = createServer((req, res) => handle(req, res));
  const leadership = config.standby ? createLeadership({ lease: createLeaseRepository(db, randomUUID(), LEASE_MS), onLost: () => onReplaced() }) : null;
  if (leadership) await waitForTurn(leadership, config, server, (app) => { handle = app; });
  const mayDecide = leadership ? leadership.isLeading : () => true;

  const predictions = await createPredictionRepository(db).loadLatest();
  const graph = await loadGraph(predictions);
  const missing = [...graph.edges.keys()].filter((id) => !predictions.has(id)).length;
  if (missing > 0) {
    console.warn(`${missing} roads have no traffic prediction and use free-flow speed. Run "npm run load:predictions".`);
  }

  const repos = { areas: createAreaRepository(db), graphs: createAreaGraphRepository(db), of: reposFor(db, { owner: randomUUID(), term: leadership?.getTerm() ?? null }) };
  const first = repos.of(DEFAULT_AREA);
  const lists = await Promise.all([first.ambulances.listActive(), first.hospitals.listActive(), first.signals.list()]);
  if (lists.some((list) => list.length === 0)) {
    await client.close();
    throw new Error('The database is missing ambulances, hospitals or signals. Run "npm run seed" first.');
  }

  const registrations = createRegistrationRepository(db);
  await registrations.releaseUnfinished();

  const { realOnly } = config;
  const sendAlert = createSender(config.alertUrl);
  const serverErrors = createErrorCounter();
  const failedLogins = createErrorCounter();
  const isDatabaseOk = () => db.command({ ping: 1 }, { timeoutMS: 2000 }).then(() => true, () => false);
  const getBackupAt = () => lastBackupAt(db).catch(() => undefined);
  const isSavingLate = () => manager.list().some((runtime) => runtime.isSavingLate());
  const monitor = createMonitor({
    send: sendAlert,
    ...(realOnly && { remindMs: remindAfter }),
    look: async () => findProblems({
      world: manager.get(DEFAULT_AREA)?.runner.getWorld() ?? { emergencies: [], ambulances: [] }, // only looked at with real ambulances, and those are all in this area
      realOnly, databaseOk: await isDatabaseOk(), savingLate: isSavingLate(), errors: serverErrors.recent(),
      failedLogins: failedLogins.recent(), ...(realOnly && { backupAt: await getBackupAt() }),
    }),
  });

  // Crews are told only if this server really sends them.
  const subscriptions = createPushSubscriptionRepository(db);
  const sendsCrews = realOnly && !config.shadow;
  let crewAlerts = null;
  function prepareCrews(runtime) {
    if (runtime.id !== DEFAULT_AREA) return;
    const { runner, fleet } = runtime;
    const alertPhones = new Map(fleet.map(({ id, alertPhone = null }) => [id, alertPhone]));
    if (sendsCrews) {
      crewAlerts = createCrewAlerts({
        getWorld: runner.getWorld, subscriptions, push: config.push && createPush(config.push), sms: createSms(config.smsProvider),
        ambulanceOf: (id) => ({ code: runner.getWorld().ambulances.find((item) => item.id === id)?.code, alertPhone: alertPhones.get(id) }),
      });
      for (const call of runner.getWorld().emergencies) crewAlerts.look(call); // again, because an alert can have been lost
      runtime.onCall(crewAlerts.look);
    }
    Object.assign(runtime.crewContact, {
      setPhone: (id, number) => alertPhones.set(id, number), smsProvider: config.smsProvider,
      ...(sendsCrews && { subscriptions, dispatchPhone: config.dispatchPhone, pushKey: config.push && publicPushKey(config.push.privateKey) }),
    });
  }

  let hub = null;
  const { meta: { bbox } } = await readDataFile('graph.json');
  await repos.areas.ensureDefault({
    id: DEFAULT_AREA, name: 'Indiranagar, Bengaluru', builtIn: true, hospitalId: null, radiusKm: null, bbox,
    centre: [(bbox.south + bbox.north) / 2, (bbox.west + bbox.east) / 2], roadCount: countRoads(graph), signalCount: graph.junctions.list.length,
  });
  const system = createAreaSystem({
    repos, config, build: (input) => buildInWorker(input, { servers: serversWith(config.overpassUrl) }), getHub: () => hub, tell: monitor.tell, onOpen: prepareCrews,
    builtIn: { graph, demand: await readDataFile('demand.json'), waitingSpots: await readDataFile('waitingSpots.json') },
    runtimeOptions: { mayDecide, takeOver: leadership !== null, onReplaced: () => onReplaced() },
    ...(realOnly && { onFatal: () => shutdown(1, { crashed: true, lastWords: 'The simulation stopped because of an error. The server restarts.' }) }),
  });
  const { manager } = system;
  await system.start(realOnly ? [] : await listBusyAreas(db));

  const users = createUserRepository(db);
  const endedLogins = createEndedLoginRepository(db);
  const logoutRecorder = createRecorder({ save: (entry) => endedLogins.save(entry) });
  const [versions, ended] = await Promise.all([users.tokenVersions(), endedLogins.list()]);
  const sessions = createSessions({
    tokens: createTokens(config.jwtSecret), versions, ended,
    onEnd(id) {
      hub?.endSession(id);
      subscriptions.removeUsers([id]).catch((error) => console.error(`Could not forget the phones of a login: ${error.message}`));
    }, onEndOne: (id) => hub?.endLogin(id), saveEnded: logoutRecorder.record,
  });
  handle = createApp({
    ...(leadership && { mayDecide }),
    areas: manager,
    areaRecords: repos.areas,
    onRetry: system.queue.wake,
    mapHelp: realOnly ? null : { ...system.queue, roadBoxOf: system.roadBoxOf },
    onNewArea: system.queue.wake,
    reposOf: repos.of,
    bookings: realOnly ? null : { find: createBookingLinkRepository(db).find, secret: config.jwtSecret },
    ownAreas: realOnly ? null : { maxRadiusKm: config.maxAreaRadiusKm },
    trackerSecret: config.trackerSecret,
    isSavingLate,
    onServerError: serverErrors.add,
    onFailedLogin: failedLogins.add,
    getBackupAt,
    realOnly,
    shadow: config.shadow,
    sessions,
    vault: createVault(config.jwtSecret),
    behindProxy: config.behindProxy,
    users,
    registrations,
    crewContact: { subscriptions }, // for a logout
    countClients: () => hub?.count() ?? 0,
    allowedOrigins: config.allowedOrigins,
    pingDb: () => db.command({ ping: 1 }, { timeoutMS: 2000 }),
  });

  // With real ambulances, the exact places of patients are deleted after some days. The simulation has no real patients.
  const erasePatients = async () => {
    const before = new Date(Date.now() - config.patientDataDays * 24 * 3600 * 1000);
    try {
      const count = await first.emergencies.erasePatients({ before });
      if (count > 0) console.log(`Deleted the exact place of the patient from ${count} old calls.`);
    } catch (error) {
      console.error(`Could not delete old patient data: ${error.message}`);
    }
  };
  const timers = [setInterval(() => monitor.check(), 30_000), setInterval(() => manager.closeIdle().catch((error) => console.error(`An area could not stop: ${error.message}`)), 60_000)];
  if (realOnly) {
    timers.push(setInterval(erasePatients, 3600 * 1000));
    erasePatients();
  }

  // A call that the server before this one was just saving. Its caller may have heard "saved", so it must not be forgotten.
  if (leadership) {
    timers.push(setInterval(async () => {
      for (const { runner, emergencies } of manager.list()) {
        try {
          const calls = mayDecide() ? await emergencies.takeOverOpen() : [];
          if (calls.length === 0) continue;
          runner.change((current) => adoptCalls(current, calls));
          monitor.tell('A call from the server before this one was taken over late. Look at the list of calls.');
        } catch (error) {
          console.error(`Could not look for calls of the server before this one: ${error.message}`);
        }
      }
    }, 5000));
  }

  let listening = false;
  let stopping = false;
  /** @param {boolean} [options.crashed]  something is broken that must not go on. The host starts the server again */
  async function shutdown(exitCode, { crashed = false, lastWords = null } = {}) {
    if (stopping) return;
    stopping = true;
    for (const timer of timers) clearInterval(timer);
    crewAlerts?.stop();
    const told = lastWords && sendAlert(lastWords).catch((error) => console.error(`Could not send an alert: ${error.message}`));
    server.close();
    const stopped = system.stop({ crashed, save: listening });
    hub?.close();
    await Promise.all([stopped, logoutRecorder.stop()]);
    await leadership?.stop().catch(() => {}); // the other server can start at once
    await told;
    await client.close();
    process.exit(exitCode);
  }
  onReplaced = () => {
    console.warn('Another server leads now. This one stops.');
    shutdown(1);
  };
  for (const name of ['uncaughtException', 'unhandledRejection']) {
    process.on(name, (error) => {
      logLine('error', 'SERVER STOPPED', { cause: name, error: describeError(error) });
      shutdown(1, { crashed: true, lastWords: 'The server stopped because of an unexpected error. It restarts.' });
    });
  }
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  const whenServing = () => {
    listening = true;
    hub = createHub({
      mayDecide,
      server,
      shadow: config.shadow,
      allowedOrigins: config.allowedOrigins,
      verifyToken: sessions.verify,
      behindProxy: config.behindProxy,
      openArea: manager.open,
      getSnapshot: (areaId) => manager.get(areaId).getSnapshot(),
      ownerOf: (ambulanceId, areaId) => ownerIn(manager.get(areaId)?.runner.getWorld() ?? { ambulances: [] })(ambulanceId),
      getRaceMessages: (id, areaId) => manager.get(areaId)?.getRaceMessages(id) ?? [],
    });
    if (!realOnly) system.queue.start().catch((error) => console.error(`The maps of new areas cannot be built: ${error.message}`));
    console.log(`GoldenHour server: http://${config.host}:${config.port}`);
    if (realOnly) console.log(config.shadow ? 'Shadow mode: it only watches real ambulances.' : 'SHADOW_MODE is off: this server sends real ambulances. It was never proven safe for that.');
  };
  server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${config.port} is already in use. Stop the other program or change PORT.`
        : error,
    );
    shutdown(1);
  });
  if (server.listening) whenServing();
  else server.listen(config.port, config.host, whenServing);
}

/** Listens already, so that the host sees a living server, but answers nothing else until it is its turn. */
async function waitForTurn(leadership, config, server, setHandler) {
  setHandler(createStandbyApp(config));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => { server.off('error', reject); resolve(); });
  });
  let waiting = false;
  for (;;) {
    const isTurn = await leadership.take().catch((error) => { console.error(`Could not ask if this server may lead: ${error.message}`); return false; });
    if (isTurn) break;
    if (!waiting) console.log('Another server leads. This one waits as its standby.');
    waiting = true;
    await new Promise((resolve) => { setTimeout(resolve, 2000); });
  }
  console.log(`This server leads now, term ${leadership.getTerm()}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
