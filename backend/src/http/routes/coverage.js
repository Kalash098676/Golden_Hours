import { Router } from 'express';
import { allow } from '../auth.js';
import { createCoverage } from '../coverageView.js';

export function coverageRoutes({ graph, roads, runner, demand }) {
  const router = Router();
  const coverage = createCoverage(graph, roads, demand);
  router.get('/', allow('admin', 'dispatcher'), (req, res) => res.json(coverage(runner.getWorld())));
  return router;
}
