// Starts everything: settings, graph, database, simulation, HTTP and WebSocket.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createSessions } from './auth/sessions.js';
import { createTokens } from './auth/tokens.js';
import { readConfig } from './config.js';
import { createWorld } from './core/engine.js';
import { createPlanner } from './core/redeploy.js';
import { connectDb, ensureIndexes } from './db/connect.js';
import { createAuditRepository } from './db/repositories/audit.js';
import { createEmergencyRepository } from './db/repositories/emergencies.js';
import { createAmbulanceRepository, createHospitalRepository } from './db/repositories/named.js';
import { createAnalyticsRepository, createRaceRepository } from './db/repositories/races.js';
import { createRegistrationRepository } from './db/repositories/registrations.js';
import { createDecisionRepository, createSignalRepository } from './db/repositories/signals.js';
import { createCongestionRepository, createPredictionRepository } from './db/repositories/traffic.js';
import { createUserRepository } from './db/repositories/users.js';
import { createApp } from './http/app.js';
import { loadGraph, readDataFile } from './loadGraph.js';
import { createPhones } from './sim/phones.js';
import { createRaceRunner } from './sim/raceRunner.js';
import { createRecorder } from './sim/recorder.js';
import { createSimRunner } from './sim/simRunner.js';
import { createHub } from './ws/hub.js';
import { eventMessage, publicResult, raceStateMessage, snapshotMessage, stateMessage } from './ws/messages.js';

async function main() {
  const config = readConfig();
  const { client, db } = await connectDb(config);
  await ensureIndexes(db);

  const predictions = await createPredictionRepository(db).loadLatest();
  const graph = await loadGraph(predictions);
  const missing = [...graph.edges.keys()].filter((id) => !predictions.has(id)).length;
  if (missing > 0) {
    console.warn(`${missing} roads have no traffic prediction and use free-flow speed. Run "npm run load:predictions".`);
  }

  const demand = await readDataFile('demand.json');
  const ambulances = createAmbulanceRepository(db);
  const hospitals = createHospitalRepository(db);
  const emergencies = createEmergencyRepository(db);
  const signals = createSignalRepository(db);
  const [fleet, hospitalList, signalList] = await Promise.all([
    ambulances.listActive(), hospitals.listActive(), signals.list(),
  ]);
  if ([fleet, hospitalList, signalList].some((list) => list.length === 0)) {
    await client.close();
    throw new Error('The database is missing ambulances, hospitals or signals. Run "npm run seed" first.');
  }

  const interrupted = await emergencies.interruptUnfinished();
  if (interrupted > 0) console.log(`Marked ${interrupted} unfinished emergencies as INTERRUPTED.`);

  const registrations = createRegistrationRepository(db);
  await registrations.releaseUnfinished();

  const runId = randomUUID(); // tells apart the emergencies of each server run
  const decisions = createDecisionRepository(db, runId);
  const recorder = createRecorder({ save: (emergency) => emergencies.save(emergency, runId) });
  const decisionRecorder = createRecorder({ save: (decision) => decisions.save(decision) });
  const congestionEvents = createCongestionRepository(db, runId);
  const congestionRecorder = createRecorder({ save: (congestion) => congestionEvents.save(congestion) });
  const world = createWorld(graph, {
    ambulances: fleet.map(({ id, code, homeNodeId, hospitalId, duty, mode }) => ({ id, code, nodeId: homeNodeId, hospitalId, duty, mode })),
    hospitals: hospitalList,
    signals: signalList,
  });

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
      console.error('A race stopped:', error);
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
  const getSnapshot = () => snapshotMessage(graph, runner.getWorld(), runner.getSettings());
  const runner = createSimRunner({
    graph,
    world,
    speed: config.simSpeed,
    planner: createPlanner(graph, demand, { saved: await readDataFile('waitingSpots.json') }),
    onState: (current) => hub.broadcast(stateMessage(graph, current, runner.getSettings())),
    onEvents: (events) => {
      for (const event of events) {
        if (event.type === 'FLEET_CHANGED') {
          hub.broadcast(getSnapshot());
          continue;
        }
        hub.broadcast(eventMessage(graph, event));
        if (event.type === 'EMERGENCY_UPDATED') recorder.record(event.emergency);
        if (event.type === 'SIGNAL_DECISION') decisionRecorder.record(event.decision);
      }
    },
    onError: (error) => {
      console.error('The simulation stopped:', error);
      shutdown(1);
    },
  });

  const phones = createPhones({ onChange: (list) => hub?.broadcast({ type: 'phones.updated', payload: { phones: list } }) });
  const users = createUserRepository(db);
  const sessions = createSessions({
    tokens: createTokens(config.jwtSecret), versions: await users.tokenVersions(), onEnd: (id) => hub?.endSession(id),
  });
  const app = createApp({
    graph,
    demand,
    sessions,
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
    recordCongestion: congestionRecorder.record,
    runner,
    countClients: () => hub?.count() ?? 0,
    allowedOrigins: config.allowedOrigins,
    pingDb: () => db.command({ ping: 1 }, { timeoutMS: 2000 }),
  });
  const server = createServer(app);

  let stopping = false;
  async function shutdown(exitCode) {
    if (stopping) return;
    stopping = true;
    runner.stop();
    raceRunner.stopAll();
    phones.removeAll();
    hub?.close();
    server.close();
    await Promise.all([recorder, decisionRecorder, congestionRecorder, raceRecorder, auditRecorder].map((each) => each.stop()));
    await client.close();
    process.exit(exitCode);
  }
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  server.on('error', (error) => {
    console.error(
      error.code === 'EADDRINUSE'
        ? `Port ${config.port} is already in use. Stop the other program or change PORT.`
        : error,
    );
    shutdown(1);
  });
  server.listen(config.port, config.host, () => {
    hub = createHub({
      server,
      allowedOrigins: config.allowedOrigins,
      verifyToken: sessions.verify,
      behindProxy: config.behindProxy,
      getSnapshot,
      getRaceMessages,
    });
    runner.start();
    console.log(`GoldenHour server: http://${config.host}:${config.port}`);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
