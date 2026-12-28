// Starts everything: settings, graph, database, simulation, HTTP and WebSocket.

import { createServer } from 'node:http';
import { readConfig } from './config.js';
import { createWorld } from './core/engine.js';
import { connectDb, ensureIndexes } from './db/connect.js';
import { createAmbulanceRepository } from './db/repositories/ambulances.js';
import { createHospitalRepository } from './db/repositories/hospitals.js';
import { createApp } from './http/app.js';
import { loadGraph, readDataFile } from './loadGraph.js';
import { createSimRunner } from './sim/simRunner.js';
import { createHub } from './ws/hub.js';
import { snapshotMessage, stateMessage } from './ws/messages.js';

async function main() {
  const config = readConfig();
  const [graph, patrol] = await Promise.all([loadGraph(), readDataFile('patrolPath.json')]);
  const { client, db } = await connectDb(config);
  await ensureIndexes(db);

  const ambulances = createAmbulanceRepository(db);
  const hospitals = createHospitalRepository(db);
  const fleet = await ambulances.listActive();
  if (fleet.length === 0) {
    await client.close();
    throw new Error('The database has no ambulances. Run "npm run seed" first.');
  }

  // Phase 1: the first ambulance drives the patrol loop, the others are parked.
  const world = createWorld(
    graph,
    fleet.map(({ id, code, homeNodeId }, i) => ({
      id,
      code,
      nodeId: homeNodeId,
      patrolEdgeIds: i === 0 ? patrol.edgeIds : null,
    })),
  );

  let hub;
  const runner = createSimRunner({
    graph,
    world,
    speed: config.simSpeed,
    onState: (current) => hub.broadcast(stateMessage(current, runner.getSettings())),
    onError: (error) => {
      console.error('The simulation stopped:', error);
      shutdown(1);
    },
  });

  const app = createApp({
    graph,
    ambulances,
    hospitals,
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
