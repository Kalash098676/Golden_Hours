import { Router } from 'express';
import { allow } from '../auth.js';
import { createCoverage, createExpectedCalls } from '../coverageView.js';

export function coverageRoutes({ graph, roads, runner, demand }) {
  const router = Router();
  const coverage = createCoverage(graph, roads, demand);
  const expected = demand && createExpectedCalls(graph, demand); // the small cities of most tests have none
  router.get('/', allow('admin', 'dispatcher'), (req, res) => res.json(coverage(runner.getWorld())));
  router.get('/expected', allow('admin', 'dispatcher'), (req, res) => res.json(expected(runner.getWorld())));
  return router;
}
