import { Router } from 'express';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';

export function analyticsRoutes({ analytics }) {
  const router = Router();
  router.use(allow('admin', 'dispatcher'));

  router.get('/summary', async (req, res) => {
    const [trips, races] = await Promise.all([analytics.tripSummary(), analytics.raceSummary()]);
    res.json({ trips, races });
  });

  router.get('/model', async (req, res) => {
    const model = await analytics.latestModel();
    if (!model) throw new HttpError(404, 'NO_MODEL', 'No predictions are loaded. Run "npm run load:predictions".');
    res.json(model);
  });

  return router;
}
