import express from 'express';
import { errorHandler, notFound } from './errors.js';
import { cityRoutes } from './routes/city.js';
import { simulationRoutes } from './routes/simulation.js';

/** Builds the Express app. Everything it needs is passed in, so it is easy to test. */
export function createApp({ graph, ambulances, hospitals, runner, pingDb }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/health', async (req, res) => {
    const dbOk = await pingDb().then(() => true, () => false);
    res.status(dbOk ? 200 : 503).json({ server: 'ok', database: dbOk ? 'ok' : 'unavailable' });
  });
  app.use('/api/simulation', simulationRoutes(runner));
  app.use('/api', cityRoutes({ graph, ambulances, hospitals }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
