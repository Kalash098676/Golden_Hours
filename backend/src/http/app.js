import express from 'express';
import { errorHandler, notFound } from './errors.js';
import { roadShapes } from './roadShapes.js';
import { cityRoutes } from './routes/city.js';
import { emergencyRoutes } from './routes/emergencies.js';
import { routingRoutes } from './routes/routing.js';
import { signalRoutes } from './routes/signals.js';
import { simulationRoutes } from './routes/simulation.js';
import { trafficRoutes } from './routes/traffic.js';

/** Builds the Express app. Everything it needs is passed in, so it is easy to test. */
export function createApp({ graph, ambulances, hospitals, emergencies, signals, decisions, runner, recordCongestion, pingDb }) {
  const roads = roadShapes(graph);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/health', async (req, res) => {
    const dbOk = await pingDb().then(() => true, () => false);
    res.status(dbOk ? 200 : 503).json({ server: 'ok', database: dbOk ? 'ok' : 'unavailable' });
  });
  app.use('/api/simulation', simulationRoutes(runner));
  app.use('/api/emergencies', emergencyRoutes({ graph, runner, emergencies }));
  app.use('/api/routes', routingRoutes({ graph, runner }));
  app.use('/api/traffic', trafficRoutes({ graph, roads, runner, recordCongestion }));
  app.use('/api', signalRoutes({ signals, decisions, runner }));
  app.use('/api', cityRoutes({ graph, roads, ambulances, hospitals, runner }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
