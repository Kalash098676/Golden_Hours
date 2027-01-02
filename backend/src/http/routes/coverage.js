import { Router } from 'express';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { createCoverage, createExpectedCalls } from '../coverageView.js';

const noPredictions = () => new HttpError(409, 'NO_PREDICTIONS', 'There are no predictions for this area yet');

export function coverageRoutes({ graph, roads, runner, demand, area }) {
  const router = Router();
  // The areas of other hospitals have no predictions, so nothing can be planned there.
  const coverage = area && !demand ? null : createCoverage(graph, roads, demand);
  const expected = demand && createExpectedCalls(graph, demand); // only the built-in area has predictions
  router.get('/', allow('admin', 'dispatcher'), (req, res) => {
    if (!coverage) throw noPredictions();
    res.json(coverage(runner.getWorld()));
  });
  router.get('/expected', allow('admin', 'dispatcher'), (req, res) => {
    if (!expected) throw noPredictions();
    res.json(expected(runner.getWorld()));
  });
  return router;
}
