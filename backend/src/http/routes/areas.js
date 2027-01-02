// The area of the person who is logged in, and for admins the list of all areas and the help with their maps.

import express, { Router } from 'express';
import { needsMap } from '../../areas/buildQueue.js';
import { areaOf, waitsForAdmin } from '../../areas/manager.js';
import { roadQuery } from '../../areas/osm.js';
import { MOST_PACKED_MB } from '../../areas/uploadedRoads.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';

/** What a page needs to draw the right map. */
const areaView = ({ id, name, centre, bbox, radiusKm = null, status, error = null, roadCount, signalCount, builtIn = false, turnRules = null, mapFormat, renewError = null, serverRefused = false, takenUntil = null }) => ({
  id, name, centre, bbox, radiusKm, status, error, roadCount, signalCount, turnRules,
  // The roads are from an older version and are built again as soon as no call is open.
  isOutdated: status === 'READY' && needsMap({ status, builtIn, mapFormat }), renewError,
  // The server could not download the roads. If nobody else does it now, an admin has to help.
  serverRefused, waitsForAdmin: waitsForAdmin({ status, serverRefused, takenUntil }), isTaken: status === 'BUILDING' || takenUntil > Date.now(),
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

/**
 * @param {() => void} [deps.onRetry]  wakes the queue that builds the maps
 * @param {object} [deps.mapHelp]  { lend, checkLoan, finish, giveBack } of that queue and roadBoxOf, for browsers that download the roads
 */
export function areaAdminRoutes({ areaRecords, onRetry = () => {}, mapHelp = null }) {
  const router = Router();
  let isReceiving = false; // one upload at a time, because each needs memory
  const requireHelp = (req, res, next) => next(mapHelp ? undefined : new HttpError(404, 'NO_MAP_HELP', 'This server builds no maps'));
  router.use(allow('admin'));
  router.get('/', async (req, res) => res.json((await areaRecords.listAll()).map(areaView)));

  router.post('/:id/retry', async (req, res) => {
    const area = await areaRecords.move(req.params.id, 'FAILED', { status: 'PENDING', tries: 0, nextTryAt: new Date(), serverRefused: false, takenBy: null, takenUntil: null });
    if (!area) throw new HttpError(409, 'NOT_FAILED', 'Only a map that could not be built can be tried again');
    describe(res, area.name);
    onRetry();
    res.status(202).json(areaView(area));
  });

  // OpenStreetMap refuses many servers, but not the browser of an admin. It gets the question, and sends the answer here.
  router.post('/:id/roads', requireHelp, async (req, res) => {
    const { area, code } = await mapHelp.lend(req.params.id);
    const box = mapHelp.roadBoxOf(area);
    res.status(201).json({ code, box, query: roadQuery(box) });
  });

  router.post('/:id/roads/:code', requireHelp, async (req, res, next) => {
    await mapHelp.checkLoan(req.params.id, req.params.code); // before anything large is read
    if (isReceiving) throw new HttpError(409, 'UPLOAD_BUSY', 'Another map is being uploaded. Try again in a minute.');
    if (res.closed) return; // the browser has left already
    isReceiving = true;
    res.once('close', () => { isReceiving = false; });
    next();
  }, express.raw({ type: 'application/gzip', limit: `${MOST_PACKED_MB}mb`, inflate: false }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'BAD_ROADS', 'Send the roads as application/gzip');
    const area = await mapHelp.finish(req.params.id, req.params.code, req.body);
    onRetry(); // the next map may be waiting
    describe(res, area.name);
    res.json(areaView(area));
  });

  router.delete('/:id/roads/:code', requireHelp, async (req, res) => {
    await mapHelp.giveBack(req.params.id, req.params.code);
    res.status(204).end();
  });
  return router;
}
