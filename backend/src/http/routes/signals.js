import { Router } from 'express';
import { PHASE_COUNT } from '../../core/signals/junctions.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject, requireWholeNumber } from '../validate.js';

export function parseTimings(body) {
  const { green, yellow, allRed } = requireObject(body, ['green', 'yellow', 'allRed']);
  if (!Array.isArray(green) || green.length !== PHASE_COUNT) {
    throw invalidInput(`green must be a list of ${PHASE_COUNT} times, one per phase`);
  }
  for (const seconds of green) requireWholeNumber(seconds, 'green', { min: 10, max: 120 });
  requireWholeNumber(yellow, 'yellow', { min: 3, max: 6 });
  requireWholeNumber(allRed, 'allRed', { min: 1, max: 5 });
  return { green, yellow, allRed };
}

export function signalRoutes({ signals, decisions, runner }) {
  const router = Router();

  router.get('/signals', allow('admin', 'dispatcher'), async (req, res) => res.json(await signals.list()));

  router.patch('/signals/:junctionId', allow('admin'), async (req, res) => {
    const updated = await signals.setTimings(req.params.junctionId, parseTimings(req.body));
    if (!updated) throw new HttpError(404, 'NOT_FOUND', 'No junction has that id');
    runner.updateSignalTimings(updated.junctionId, updated.timings);
    describe(res, updated.name ?? updated.junctionId, updated.timings);
    res.json(updated);
  });

  router.get('/signal-decisions', allow('admin', 'dispatcher'), async (req, res) => {
    const limit = requireWholeNumber(Number(req.query.limit ?? 20), 'limit', { min: 1, max: 100 });
    res.json(await decisions.listRecent(limit));
  });

  return router;
}
