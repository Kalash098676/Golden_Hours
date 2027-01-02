// The area of the person who is logged in, and the list of all areas for admins.

import { Router } from 'express';
import { areaOf } from '../../areas/manager.js';
import { MAP_FORMAT } from '../../areas/mapFormat.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';

/** What a page needs to draw the right map. */
const areaView = ({ id, name, centre, bbox, radiusKm = null, status, error = null, roadCount, signalCount, builtIn = false, turnRules = null, mapFormat, renewError = null }) => ({
  id, name, centre, bbox, radiusKm, status, error, roadCount, signalCount, turnRules,
  // The roads are from an older version and are built again as soon as no call is open.
  isOutdated: status === 'READY' && !builtIn && !(mapFormat >= MAP_FORMAT), renewError,
  // Planned waiting spots, the heatmap and automatic moves need predictions, and only the built-in area has them.
  hasPredictions: builtIn,
});

export function areaRoutes({ areaRecords }) {
  const router = Router();
  router.get('/', async (req, res) => { // any logged-in user, also while the map is being built
    const area = await areaRecords.findById(areaOf(req.user, req.get('x-area')));
    if (!area) throw new HttpError(404, 'NO_AREA', 'No area has that id');
    res.json(areaView(area));
  });
  return router;
}

/** @param {() => void} [deps.onRetry]  wakes the queue that builds the maps */
export function areaAdminRoutes({ areaRecords, onRetry = () => {} }) {
  const router = Router();
  router.use(allow('admin'));
  router.get('/', async (req, res) => res.json((await areaRecords.listAll()).map(areaView)));

  router.post('/:id/retry', async (req, res) => {
    const area = await areaRecords.move(req.params.id, 'FAILED', { status: 'PENDING', tries: 0, nextTryAt: new Date() });
    if (!area) throw new HttpError(409, 'NOT_FAILED', 'Only a map that could not be built can be tried again');
    describe(res, area.name);
    onRetry();
    res.status(202).json(areaView(area));
  });
  return router;
}
