// Starts everything: settings, graph, database, simulation, HTTP and WebSocket.

import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readConfig } from './config.js';
import { createWorld } from './core/engine.js';
import { connectDb, ensureIndexes } from './db/connect.js';
import { createAmbulanceRepository } from './db/repositories/ambulances.js';
import { createEmergencyRepository } from './db/repositories/emergencies.js';
import { createHospitalRepository } from './db/repositories/hospitals.js';
import { createApp } from './http/app.js';
import { createDecisionRepository, createSignalRepository } from './db/repositories/signals.js';
import { createCongestionRepository, createPredictionRepository } from './db/repositories/traffic.js';
import { loadGraph } from './loadGraph.js';
import { createRecorder } from './sim/recorder.js';
import { createSimRunner } from './sim/simRunner.js';
import { createHub } from './ws/hub.js';
import { eventMessage, snapshotMessage, stateMessage } from './ws/messages.js';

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

  const ambulances = createAmbulanceRepository(db);
  const hospitals = createHospitalRepository(db);
  const emergencies = createEmergencyRepository(db);
  const signals = createSignalRepository(db);
  const [fleet, hospitalList, signalList] = await Promise.all([
    ambulances.listActive(), hospitals.list(), signals.list(),
  ]);
  if ([fleet, hospitalList, signalList].some((list) => list.length === 0)) {
    await client.close();
    throw new Error('The database is missing ambulances, hospitals or signals. Run "npm run seed" first.');
  }

  const interrupted = await emergencies.interruptUnfinished();
  if (interrupted > 0) console.log(`Marked ${interrupted} unfinished emergencies as INTERRUPTED.`);

  const runId = randomUUID(); // tells apart the emergencies of each server run
  const decisions = createDecisionRepository(db, runId);
  const recorder = createRecorder({ save: (emergency) => emergencies.save(emergency, runId) });
  const decisionRecorder = createRecorder({ save: (decision) => decisions.save(decision) });
  const congestionEvents = createCongestionRepository(db, runId);
  const congestionRecorder = createRecorder({ save: (congestion) => congestionEvents.save(congestion) });
  const world = createWorld(graph, {
    ambulances: fleet.map(({ id, code, homeNodeId }) => ({ id, code, nodeId: homeNodeId })),
    hospitals: hospitalList,
    signals: signalList,
  });

  let hub;
  const runner = createSimRunner({
    graph,
    world,
    speed: config.simSpeed,
    onState: (current) => hub.broadcast(stateMessage(graph, current, runner.getSettings())),
    onEvents: (events) => {
      for (const event of events) {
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

  const app = createApp({
    graph,
    ambulances,
    hospitals,
    emergencies,
    signals,
    decisions,
    recordCongestion: congestionRecorder.record,
    runner,
    pingDb: () => db.command({ ping: 1 }, { timeoutMS: 2000 }),
  });
  const server = createServer(app);

  let stopping = false;
  async function shutdown(exitCode) {
    if (stopping) return;
    stopping = true;
    runner.stop();
    hub?.close();
    server.close();
    await Promise.all([recorder, decisionRecorder, congestionRecorder].map((each) => each.stop()));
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
      getSnapshot: () => snapshotMessage(graph, runner.getWorld(), runner.getSettings()),
    });
    runner.start();
    console.log(`GoldenHour server: http://${config.host}:${config.port}`);
  });
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
