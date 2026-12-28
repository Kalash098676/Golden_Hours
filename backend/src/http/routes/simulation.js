import { Router } from 'express';
import { ALLOWED_SPEEDS } from '../../config.js';
import { HttpError } from '../errors.js';

export function parseSettings(body) {
  const invalid = (message) => new HttpError(400, 'INVALID_INPUT', message);
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw invalid('Send a JSON object');
  }
  const { paused, speed, ...unknown } = body;
  if (Object.keys(unknown).length > 0) throw invalid(`Unknown field: ${Object.keys(unknown)[0]}`);
  if (paused === undefined && speed === undefined) throw invalid('Send paused, speed or both');
  if (paused !== undefined && typeof paused !== 'boolean') throw invalid('paused must be true or false');
  if (speed !== undefined && !ALLOWED_SPEEDS.includes(speed)) {
    throw invalid(`speed must be one of ${ALLOWED_SPEEDS.join(', ')}`);
  }
  return { paused, speed };
}

export function simulationRoutes(runner) {
  const router = Router();
  router.patch('/', (req, res) => {
    res.json(runner.updateSettings(parseSettings(req.body)));
  });
  return router;
}
