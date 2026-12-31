// Starts everything: settings, graph, database, simulation, HTTP and WebSocket.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createSessions } from './auth/sessions.js';
import { createVault } from './auth/twoFactor.js';
import { claimDatabase, lastBackupAt } from './db/databaseKind.js';
import { createEndedLoginRepository } from './db/repositories/endedLogins.js';
import { createTokens } from './auth/tokens.js';
import { readConfig } from './config.js';
import { atRealTime, createWorld } from './core/engine.js';
import { adoptCalls, restoreWorld, startingFleet, takeSnapshot } from './core/restore.js';
import { createPlanner } from './core/redeploy.js';
import { connectDb, ensureIndexes } from './db/connect.js';
import { createAuditRepository } from './db/repositories/audit.js';
import { createEmergencyRepository, ReplacedError } from './db/repositories/emergencies.js';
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
import { createPriorityDesk, neededSignals } from './sim/priorityDesk.js';
import { createSimulatedController } from './sim/simulatedController.js';
import { createStandbyApp } from './http/standby.js';
import { loadGraph, readDataFile } from './loadGraph.js';
import { createTrackers } from './sim/trackers.js';
import { createPhones } from './sim/phones.js';
import { createRaceRunner } from './sim/raceRunner.js';
import { createErrorCounter, createMonitor, createSender, findProblems, remindAfter } from './monitor.js';
import { describeError, logLine } from './http/requestLog.js';
import { ownerIn } from './http/scope.js';
import { createRealClock } from './sim/realClock.js';
import { createRecorder } from './sim/recorder.js';
import { createCrewAlerts } from './sim/crewAlerts.js';
import { createLeadership, LEASE_MS } from './sim/leadership.js';
import { createPush, publicPushKey } from './sim/push.js';
import { createSms } from './sim/sms.js';
import { createSimRunner } from './sim/simRunner.js';
import { createHub } from './ws/hub.js';
import { eventMessage, publicResult, raceStateMessage, snapshotMessage, stateMessage } from './ws/messages.js';

async function main() {
  const config = readConfig();
  const { client, db } = await connectDb(config);
  try {
    await claimDatabase(db, config); // before anything else is written
  } catch (error) {
    await client.close();
    throw error;
  }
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

  const demand = await readDataFile('demand.json');
  const ambulances = createAmbulanceRepository(db);
  const hospitals = createHospitalRepository(db);
  const emergencies = createEmergencyRepository(db, leadership?.getTerm() ?? null);
  const signals = createSignalRepository(db);
  const [fleet, hospitalList, signalList] = await Promise.all([
    ambulances.listActive(), hospitals.listActive(), signals.list(),
  ]);
  if ([fleet, hospitalList, signalList].some((list) => list.length === 0)) {
    await client.close();
    throw new Error('The database is missing ambulances, hospitals or signals. Run "npm run seed" first.');
  }

  const registrations = createRegistrationRepository(db);
  await registrations.releaseUnfinished();

  const { realOnly } = config;
  let world = createWorld(graph, { ambulances: startingFleet(fleet, realOnly), hospitals: hospitalList, signals: signalList });
  if (realOnly) ({ world } = atRealTime({ ...world, ...(config.ownOnly && { ownOnly: true }), ...(config.shadow ? { shadow: true } : { mustAccept: true }) }, Date.now() / 1000));
  // Calls go on after a restart, unless the server now runs another kind of fleet.
  const liveState = createLiveStateRepository(db, randomUUID());
  const saved = await liveState.claim();
  if (leadership) await emergencies.takeOverOpen(); // the server before this one can no longer change them
  // A state that has stopped the server twice would do it again and again, so then the city starts new.
  let crashes = saved?.crashes ?? 0;
  // With real ambulances only the snapshot is left out then, and every open call starts again from its own record.
  const isBroken = crashes >= (realOnly ? 4 : 2);
  const onlyCalls = realOnly && crashes >= 2;
  if (onlyCalls && !isBroken) console.error('The saved live state stopped the server twice. Continuing with the saved calls only.');
  if (isBroken) console.error(`The saved live state stopped the server ${crashes} times. Starting without it.`);
  let canGoOn = saved !== null && saved.realOnly === realOnly && !isBroken;
  if (canGoOn) {
    const state = onlyCalls ? { ...saved.state, ambulances: [], hospitals: [], congestion: [], emergencies: [] } : saved.state;
    const stored = await emergencies.listForRestore(state.emergencies.map(({ id }) => id));
    try {
      ({ world } = restoreWorld(graph, world, state, stored));
    } catch (error) {
      canGoOn = false; // a damaged record must not keep the server from starting
      console.error('Could not continue the saved live state:', error);
    }
  }
  if (world.emergencies.length > 0) console.log(`Continued ${world.emergencies.length} open emergencies.`);
  const interrupted = await emergencies.interruptUnfinished(world.emergencies.map(({ id }) => id));
  if (interrupted > 0) console.warn(`Marked ${interrupted} unfinished emergencies as INTERRUPTED.`);

  const sendAlert = createSender(config.alertUrl);
  const serverErrors = createErrorCounter();
  const failedLogins = createErrorCounter();
  const isDatabaseOk = () => db.command({ ping: 1 }, { timeoutMS: 2000 }).then(() => true, () => false);
  const getBackupAt = () => lastBackupAt(db).catch(() => undefined);
  const monitor = createMonitor({
    send: sendAlert,
    ...(realOnly && { remindMs: remindAfter }),
    look: async () => findProblems({
      world: runner.getWorld(), realOnly, databaseOk: await isDatabaseOk(), savingLate: recorder.isLate(10_000), errors: serverErrors.recent(),
      failedLogins: failedLogins.recent(), ...(realOnly && { backupAt: await getBackupAt() }),
    }),
  });
  if (interrupted > 0) monitor.tell(`After a restart, ${interrupted} open calls could not go on. See "Ended without confirmation" on the live map.`);

  // Tells apart the emergencies of each server run. A continued run keeps its id, because its clock goes on too.
  // The clock is another one if the saved state is from before real ambulances had real time.
  const runId = canGoOn && (saved.state.realTime ?? false) === realOnly ? saved.runId : randomUUID();
  const decisions = createDecisionRepository(db, runId);
  const recorder = createRecorder({ save: async (emergency) => {
    try {
      await emergencies.save(emergency, runId);
    } catch (error) {
      if (error instanceof ReplacedError) onReplaced();
      throw error; // never counts as saved
    }
  } });
  const decisionRecorder = createRecorder({ save: (decision) => decisions.save(decision) });
  const congestionEvents = createCongestionRepository(db, runId);
  const congestionRecorder = createRecorder({ save: (congestion) => congestionEvents.save(congestion) });
  let replaced = false;
  const stateRecorder = createRecorder({
    save: async (item) => {
      if (await liveState.save(item) || replaced) return;
      replaced = true;
      console.warn('Another server has taken over the live state. Stop this one.');
    },
  });
  const saveState = () => stateRecorder.record({ id: 'live state', state: takeSnapshot(runner.getWorld()), runId, realOnly, crashes });

  const auditLog = createAuditRepository(db);
  const auditRecorder = createRecorder({ save: (entry) => auditLog.save(entry) });
  const races = createRaceRepository(db);
  const raceRecorder = createRecorder({ save: (race) => races.save(race) });
  const finishedRace = ({ id, info, race: { results } }) => ({
    id,
    ...info,
    status: 'FINISHED',
    normal: publicResult(results.normal),
    corridor: publicResult(results.corridor),
    savedSeconds: Math.round((results.normal.totalSeconds - results.corridor.totalSeconds) * 10) / 10,
  });
  const raceRunner = createRaceRunner({
    graph,
    onUpdate: (entry) => hub.sendToRace(entry.id, raceStateMessage(graph, entry)),
    onFinish: (entry) => {
      const race = finishedRace(entry);
      raceRecorder.record(race);
      hub.sendToRace(entry.id, { type: 'race.finished', payload: race });
    },
    onError: (error, { id }) => {
      logLine('error', 'RACE STOPPED', { error: describeError(error) });
      hub.sendToRace(id, { type: 'error', payload: { message: 'The race stopped because of a problem' } });
    },
  });
  /** What someone who joins a race needs first. */
  function getRaceMessages(id) {
    const entry = raceRunner.get(id);
    if (!entry) return [{ type: 'error', payload: { message: 'That race is no longer available' } }];
    const state = raceStateMessage(graph, entry);
    return entry.timer ? [state] : [state, { type: 'race.finished', payload: finishedRace(entry) }];
  }

  let hub;
  /** Also tells the staff when calls are not saved, because a restart would then lose them. */
  const getSettings = () => ({ ...runner.getSettings(), savingLate: recorder.isLate(3000) });
  const getSnapshot = () => snapshotMessage(graph, runner.getWorld(), getSettings());
  const runner = createSimRunner({
    graph,
    world,
    speed: config.simSpeed,
    planner: createPlanner(graph, demand, { saved: await readDataFile('waitingSpots.json') }),
    onState: (current) => hub.broadcast(stateMessage(graph, current, getSettings())),
    realOnly,
    mayDecide,
    clock: realOnly ? createRealClock({ from: world.simTime }) : null,
    onEvents: (events) => {
      if (events.some(({ type }) => type === 'EMERGENCY_UPDATED')) saveState();
      for (const event of events) {
        if (event.type === 'FLEET_CHANGED') {
          hub.broadcast(getSnapshot());
          continue;
        }
        hub.broadcast(eventMessage(graph, event, runner.getWorld()));
        if (event.type === 'EMERGENCY_UPDATED') {
          recorder.record(event.emergency);
          crewAlerts?.look(event.emergency);
        }
        if (event.type === 'SIGNAL_DECISION') decisionRecorder.record(event.decision);
      }
    },
    onProblem: (error) => logLine('error', 'CALL STOPPED', { error: describeError(error) }), // the other calls go on
    onError: (error) => {
      logLine('error', 'ENGINE STOPPED', { error: describeError(error) });
      crash('The simulation stopped because of an error. The server restarts.');
    },
  });

  // Crews are told only if this server really sends them.
  const alertPhones = new Map(fleet.map(({ id, alertPhone = null }) => [id, alertPhone]));
  const subscriptions = createPushSubscriptionRepository(db);
  const sendsCrews = realOnly && !config.shadow;
  const crewAlerts = sendsCrews ? createCrewAlerts({
    getWorld: runner.getWorld, subscriptions, push: config.push && createPush(config.push), sms: createSms(config.smsProvider),
    ambulanceOf: (id) => ({ code: runner.getWorld().ambulances.find((item) => item.id === id)?.code, alertPhone: alertPhones.get(id) }),
  }) : null;
  for (const call of world.emergencies) crewAlerts?.look(call); // again, because an alert can have been lost
  const crewContact = {
    setPhone: (id, number) => alertPhones.set(id, number), smsProvider: config.smsProvider,
    ...(sendsCrews && { subscriptions, dispatchPhone: config.dispatchPhone, pushKey: config.push && publicPushKey(config.push.privateKey) }),
  };

  // Only a simulated controller exists. With real ambulances there is none, so nobody can be told that a real light is green.
  const priorityLog = createPriorityRequestRepository(db);
  const priorityRecorder = createRecorder({ save: (request) => priorityLog.save(request) });
  const priorityDesk = createPriorityDesk({
    controller: realOnly ? null : createSimulatedController({ getWorld: runner.getWorld, change: runner.change }),
    getNeeded: () => neededSignals(graph, runner.getWorld()),
    onChange: (requests) => hub?.broadcast({ type: 'priority.updated', payload: { requests } }),
    onEnd: priorityRecorder.record,
  });
  const priorityTimer = setInterval(() => { priorityDesk.check().catch((error) => console.error(`Signal requests failed: ${error.message}`)); }, 1000);
  const phones = createPhones({ onChange: (list) => hub?.broadcast({ type: 'phones.updated', payload: { phones: list } }) });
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
  const trackers = createTrackers({ graph, runner, ambulances, serviceArea: config.serviceArea ?? undefined });
  if (realOnly) trackers.load(fleet);
  const trackerTimer = setInterval(() => { if (mayDecide()) trackers.checkSilent(); }, 5000);
  const app = createApp({
    ...(leadership && { mayDecide }),
    crewContact,
    trackers,
    trackerSecret: config.trackerSecret,
    waitUntilSaved: recorder.waitUntilSaved,
    isSavingLate: () => recorder.isLate(10_000),
    onServerError: serverErrors.add,
    onFailedLogin: failedLogins.add,
    getBackupAt,
    realOnly,
    shadow: config.shadow,
    missedCalls: createMissedCallRepository(db),
    serviceArea: config.serviceArea ?? undefined, // the box around the map
    graph,
    demand,
    sessions,
    vault: createVault(config.jwtSecret),
    behindProxy: config.behindProxy,
    audit: { record: (entry) => auditRecorder.record({ id: auditLog.newId(), at: new Date(), ...entry }), list: auditLog.list },
    users,
    registrations,
    races,
    raceRunner,
    phones,
    analytics: createAnalyticsRepository(db),
    ambulances,
    hospitals,
    emergencies,
    signals,
    decisions,
    priorityDesk,
    recordCongestion: congestionRecorder.record,
    runner,
    countClients: () => hub?.count() ?? 0,
    allowedOrigins: config.allowedOrigins,
    pingDb: () => db.command({ ping: 1 }, { timeoutMS: 2000 }),
  });
  handle = app;

  // Between calls little changes, so then it is saved less often.
  let quietRounds = 0;
  const stateTimer = setInterval(() => {
    quietRounds = runner.getWorld().emergencies.length > 0 ? 0 : quietRounds + 1;
    if (quietRounds % 15 === 0) saveState();
  }, 2000);

  // With real ambulances, the exact places of patients are deleted after some days. The simulation has no real patients.
  const erasePatients = async () => {
    const before = new Date(Date.now() - config.patientDataDays * 24 * 3600 * 1000);
    try {
      const count = await emergencies.erasePatients({ before });
      if (count > 0) console.log(`Deleted the exact place of the patient from ${count} old calls.`);
    } catch (error) {
      console.error(`Could not delete old patient data: ${error.message}`);
    }
  };
  const eraseTimer = realOnly ? setInterval(erasePatients, 3600 * 1000) : null;
  if (realOnly) erasePatients();

  // A call that the server before this one was just saving. Its caller may have heard "saved", so it must not be forgotten.
  const strayTimer = leadership && setInterval(async () => {
    try {
      const calls = mayDecide() ? await emergencies.takeOverOpen() : [];
      if (calls.length === 0) return;
      runner.change((current) => adoptCalls(current, calls));
      monitor.tell('A call from the server before this one was taken over late. Look at the list of calls.');
    } catch (error) {
      console.error(`Could not look for calls of the server before this one: ${error.message}`);
    }
  }, 5000);

  const monitorTimer = setInterval(() => monitor.check(), 30_000);
  setTimeout(() => { crashes = 0; }, 60_000).unref(); // it runs well

  let listening = false;
  let stopping = false;
  async function shutdown(exitCode, lastWords = null) {
    if (stopping) return;
    stopping = true;
    clearInterval(stateTimer);
    clearInterval(monitorTimer);
    clearInterval(eraseTimer);
    clearInterval(trackerTimer);
    clearInterval(priorityTimer);
    clearInterval(strayTimer);
    crewAlerts?.stop();
    const told = lastWords && sendAlert(lastWords).catch((error) => console.error(`Could not send an alert: ${error.message}`));
    runner.stop();
    if (listening) saveState();
    else await liveState.release().catch(() => {});
    raceRunner.stopAll();
    phones.removeAll();
    hub?.close();
    server.close();
    await Promise.all([stateRecorder, recorder, decisionRecorder, congestionRecorder, raceRecorder, auditRecorder, logoutRecorder].map((each) => each.stop()));
    await leadership?.stop().catch(() => {}); // the other server can start at once
    await told;
    await client.close();
    process.exit(exitCode);
  }
  /** Something is broken that must not go on. The host starts the server again. */
  function crash(text) {
    crashes += 1;
    shutdown(1, text);
  }
  onReplaced = () => {
    console.warn('Another server leads now. This one stops.');
    shutdown(1);
  };
  for (const name of ['uncaughtException', 'unhandledRejection']) {
    process.on(name, (error) => {
      logLine('error', 'SERVER STOPPED', { cause: name, error: describeError(error) });
      crash('The server stopped because of an unexpected error. It restarts.');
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
      getSnapshot,
      ownerOf: (ambulanceId) => ownerIn(runner.getWorld())(ambulanceId),
      getRaceMessages,
    });
    runner.start();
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
