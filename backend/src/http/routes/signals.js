import { Router } from 'express';
import { PHASE_COUNT } from '../../core/signals/junctions.js';
import { createPriorityDesk } from '../../sim/priorityDesk.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject, requireWholeNumber } from '../validate.js';

const NO_DESK = createPriorityDesk({ controller: null });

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

/** @param {object} options.priorityDesk  from createPriorityDesk() */
export function signalRoutes({ signals, decisions, runner, priorityDesk = NO_DESK }) {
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

  // SIMULATED: made-up lights. null: there is no controller at all, such as with real ambulances.
  router.get('/signal-priority', allow('admin', 'dispatcher'), (req, res) => res.json({ controller: priorityDesk.kind, requests: priorityDesk.list() }));

  router.post('/signal-priority', allow('admin', 'dispatcher'), async (req, res) => {
    const { ambulanceId, junctionId } = requireObject(req.body, ['ambulanceId', 'junctionId']);
    if (typeof ambulanceId !== 'string' || typeof junctionId !== 'string') throw invalidInput('ambulanceId and junctionId must be text');
    const { request, isNew } = await priorityDesk.request({ ambulanceId, junctionId });
    describe(res, `${request.code}, ${request.junctionName}`, { state: request.state });
    res.status(isNew ? 201 : 200).json(request);
  });

  router.post('/signal-priority/:id/cancel', allow('admin', 'dispatcher'), async (req, res) => {
    const request = await priorityDesk.cancel(req.params.id);
    describe(res, `${request.code}, ${request.junctionName}`, { state: request.state });
    res.json(request);
  });

  return router;
}
