import { Router } from 'express';
import { ALLOWED_SPEEDS } from '../../config.js';
import { invalidInput, requireObject } from '../validate.js';

export function parseSettings(body) {
  const { paused, speed } = requireObject(body, ['paused', 'speed']);
  if (paused === undefined && speed === undefined) throw invalidInput('Send paused, speed or both');
  if (paused !== undefined && typeof paused !== 'boolean') throw invalidInput('paused must be true or false');
  if (speed !== undefined && !ALLOWED_SPEEDS.includes(speed)) {
    throw invalidInput(`speed must be one of ${ALLOWED_SPEEDS.join(', ')}`);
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
