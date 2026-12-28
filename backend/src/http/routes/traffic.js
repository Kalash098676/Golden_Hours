import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { freeFlowSeconds } from '../../core/routing/search.js';
import { travelTimesNow } from '../../core/traffic/travelTimes.js';
import { publicCongestion } from '../../ws/messages.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireNodeNear, requireObject, requireWholeNumber } from '../validate.js';

const MAX_AREAS = 20;
const FIELDS = ['position', 'radiusMeters', 'multiplier', 'durationMinutes'];

export function trafficRoutes({ graph, roads, runner, recordCongestion }) {
  const router = Router();

  /** Current slowdown of each road, in the same order as "roads" in /network. */
  router.get('/levels', allow('admin', 'dispatcher'), (req, res) => {
    const cost = travelTimesNow(graph, runner.getWorld());
    res.json(roads.map(({ edges }) => {
      const slowdowns = edges.map((edge) => cost(edge) / freeFlowSeconds(edge));
      return Number(Math.max(...slowdowns).toFixed(2)); // the worse direction
    }));
  });

  router.get('/congestion', allow('admin', 'dispatcher'), (req, res) => {
    res.json(runner.getWorld().congestion.map(publicCongestion));
  });

  router.post('/congestion', allow('admin'), (req, res) => {
    const { position, radiusMeters, multiplier, durationMinutes } = requireObject(req.body, FIELDS);
    requireNodeNear(graph, position, 'position');
    requireWholeNumber(radiusMeters, 'radiusMeters', { min: 50, max: 500 });
    requireWholeNumber(durationMinutes, 'durationMinutes', { min: 1, max: 120 });
    if (!Number.isFinite(multiplier) || multiplier < 1.5 || multiplier > 10) {
      throw invalidInput('multiplier must be a number from 1.5 to 10');
    }
    if (runner.getWorld().congestion.length >= MAX_AREAS) {
      throw new HttpError(409, 'TOO_MANY', `At most ${MAX_AREAS} congestion areas can be active`);
    }
    const congestion = runner.addCongestion({
      id: randomUUID(), position, radiusMeters, multiplier, durationSeconds: durationMinutes * 60,
    });
    if (congestion.edgeIds.length === 0) {
      runner.removeCongestion(congestion.id);
      throw new HttpError(400, 'NO_ROADS', 'There are no roads inside that circle');
    }
    recordCongestion(congestion);
    res.status(201).json(publicCongestion(congestion));
  });

  router.delete('/congestion/:id', allow('admin'), (req, res) => {
    const world = runner.getWorld();
    const congestion = world.congestion.find(({ id }) => id === req.params.id);
    if (!congestion) throw new HttpError(404, 'NOT_FOUND', 'That congestion has already ended');
    runner.removeCongestion(congestion.id);
    recordCongestion({ ...congestion, endsAt: world.simTime }); // it ended early
    res.status(204).end();
  });

  return router;
}
