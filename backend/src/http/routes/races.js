import { randomInt, randomUUID } from 'node:crypto';
import { Router } from 'express';
import { canTreat } from '../../core/dispatch.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireEmergencyDetails, requireNodeNear, requireObject, requireWholeNumber } from '../validate.js';

const SPEEDS = [5, 10, 30];
const MAX_SEED = 999_999;

export function raceRoutes({ graph, runner, races, raceRunner, ambulances, signals }) {
  const router = Router();
  router.use(allow('admin', 'dispatcher'));

  router.post('/', async (req, res) => {
    const body = requireObject(req.body, ['position', 'type', 'severity', 'seed', 'speed']);
    const { type, severity } = requireEmergencyDetails(body);
    const node = requireNodeNear(graph, body.position, 'position');
    const seed = body.seed === undefined
      ? randomInt(MAX_SEED + 1)
      : requireWholeNumber(body.seed, 'seed', { min: 0, max: MAX_SEED });
    const { speed = 10 } = body;
    if (!SPEEDS.includes(speed)) throw invalidInput(`speed must be one of ${SPEEDS.join(', ')}`);

    // Copy today's conditions from the live map: traffic, timings and hospitals.
    const [fleet, signalList] = await Promise.all([ambulances.listActive(), signals.list()]);
    const world = runner.getWorld();
    const hospitals = world.hospitals.map((hospital) => ({ ...hospital, freeBeds: hospital.totalBeds }));
    if (fleet.length === 0) throw new HttpError(409, 'NO_AMBULANCES', 'Add an ambulance first');
    if (!canTreat(hospitals, type)) throw new HttpError(409, 'NO_HOSPITAL', 'No hospital can treat this type');
    if (!raceRunner.canStart()) throw new HttpError(409, 'TOO_MANY', 'Three races are already running');

    const clock = { dayType: world.clock.dayType, startSeconds: (world.clock.startSeconds + world.simTime) % 86_400 };
    const id = randomUUID();
    raceRunner.start(id, {
      seed, type, severity, nodeId: node.id, hospitals, clock,
      ambulances: fleet.map(({ id: ambulanceId, code, homeNodeId }) => ({ id: ambulanceId, code, nodeId: homeNodeId })),
      signals: signalList,
      congestion: world.congestion,
      thresholdSeconds: world.corridor.thresholdSeconds,
    }, { seed, speed, type, severity, position: [node.lat, node.lon], clock });
    res.status(202).json({ id, seed });
  });

  router.get('/', async (req, res) => {
    res.json(await races.listRecent(requireWholeNumber(Number(req.query.limit ?? 10), 'limit', { min: 1, max: 100 })));
  });

  router.get('/:id', async (req, res) => {
    if (raceRunner.get(req.params.id)?.timer) return res.json({ id: req.params.id, status: 'RUNNING' });
    const race = await races.findById(req.params.id);
    if (!race) throw new HttpError(404, 'NOT_FOUND', 'No race has that id');
    return res.json(race);
  });

  return router;
}
