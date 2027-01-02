import { Router } from 'express';
import { ALLOWED_SPEEDS } from '../../config.js';
import { DAY_TYPES } from '../../core/traffic/travelTimes.js';
import { describe } from '../audit.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject, requireWholeNumber } from '../validate.js';

const FIELDS = ['paused', 'speed', 'corridorEnabled', 'corridorThreshold', 'hour', 'dayType', 'autoMove'];
// Below 10 s there is no time for minimum green (5) + yellow (3) + all-red (2).
const THRESHOLD_SECONDS = { min: 10, max: 120 };

export function parseSettings(body) {
  const { paused, speed, corridorEnabled, corridorThreshold, hour, dayType, autoMove } = requireObject(body, FIELDS);
  if (Object.keys(body).length === 0) throw invalidInput(`Send at least one of ${FIELDS.join(', ')}`);
  if (paused !== undefined && typeof paused !== 'boolean') throw invalidInput('paused must be true or false');
  if (speed !== undefined && !ALLOWED_SPEEDS.includes(speed)) {
    throw invalidInput(`speed must be one of ${ALLOWED_SPEEDS.join(', ')}`);
  }
  if (corridorEnabled !== undefined && typeof corridorEnabled !== 'boolean') {
    throw invalidInput('corridorEnabled must be true or false');
  }
  if (autoMove !== undefined && typeof autoMove !== 'boolean') throw invalidInput('autoMove must be true or false');
  if (corridorThreshold !== undefined) {
    requireWholeNumber(corridorThreshold, 'corridorThreshold', THRESHOLD_SECONDS);
  }
  if (hour !== undefined) requireWholeNumber(hour, 'hour', { min: 0, max: 23 });
  if (dayType !== undefined && !DAY_TYPES.includes(dayType)) {
    throw invalidInput(`dayType must be one of ${DAY_TYPES.join(', ')}`);
  }
  return { paused, speed, corridorEnabled, corridorThreshold, hour, dayType, autoMove };
}

export function simulationRoutes({ runner, area, demand, realOnly = false }) {
  const router = Router();
  router.patch('/', allow('admin'), (req, res) => {
    const settings = parseSettings(req.body);
    // Real crews and patients do not stop, and the hour is the one in India.
    if (realOnly && (settings.paused || (settings.speed ?? 1) !== 1 || settings.hour !== undefined || settings.dayType !== undefined)) throw new HttpError(409, 'REAL_ONLY', 'Time cannot be changed while real ambulances are used');
    if (realOnly && (settings.corridorEnabled || settings.corridorThreshold !== undefined)) throw new HttpError(409, 'REAL_ONLY', 'There are no signals while real ambulances are used');
    if (area && !demand && settings.autoMove) throw new HttpError(409, 'NO_PREDICTIONS', 'Automatic moves need predictions, and this area has none yet');
    const answer = runner.updateSettings(settings);
    describe(res, null, req.body); // only checked settings, nothing secret
    res.json(answer);
  });
  return router;
}
