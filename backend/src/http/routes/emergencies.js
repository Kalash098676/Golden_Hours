import { Router } from 'express';
import { SEVERITIES, SPECIALTY_FOR_TYPE } from '../../core/dispatch.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireNodeNear, requireObject } from '../validate.js';

const MAX_UNFINISHED = 50;
const STATUSES = ['WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL', 'COMPLETED', 'INTERRUPTED'];

export function emergencyRoutes({ graph, runner, emergencies }) {
  const router = Router();

  router.post('/', (req, res) => {
    const { position, type, severity } = requireObject(req.body, ['position', 'type', 'severity']);
    if (typeof type !== 'string' || !Object.hasOwn(SPECIALTY_FOR_TYPE, type)) {
      throw invalidInput(`type must be one of ${Object.keys(SPECIALTY_FOR_TYPE).join(', ')}`);
    }
    if (typeof severity !== 'number' || !Object.hasOwn(SEVERITIES, severity)) {
      throw invalidInput('severity must be 1 (critical), 2 (serious) or 3 (minor)');
    }
    const node = requireNodeNear(graph, position, 'position');
    if (runner.getWorld().emergencies.length >= MAX_UNFINISHED) {
      throw new HttpError(409, 'TOO_MANY', `At most ${MAX_UNFINISHED} emergencies can be open at once`);
    }
    const emergency = runner.createEmergency({ id: emergencies.newId(), type, severity, nodeId: node.id });
    res.status(201).json(emergency);
  });

  router.get('/', async (req, res) => {
    const limit = Number(req.query.limit ?? 20);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw invalidInput('limit must be from 1 to 100');
    const { status } = req.query;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw invalidInput(`status must be one of ${STATUSES.join(', ')}`);
    }
    res.json(await emergencies.listRecent({ limit, status }));
  });

  router.get('/:id', async (req, res) => {
    if (!/^[0-9a-f]{24}$/.test(req.params.id)) throw invalidInput('That is not a valid emergency id');
    const emergency = await emergencies.findById(req.params.id);
    if (!emergency) throw new HttpError(404, 'NOT_FOUND', 'No emergency has that id');
    res.json(emergency);
  });

  return router;
}
