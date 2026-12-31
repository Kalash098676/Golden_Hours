import { Router } from 'express';
import { SEVERITIES, SPECIALTY_FOR_TYPE } from '../../core/dispatch.js';
import { AREAS, tripReport, tripRows } from '../../core/tripReport.js';
import { shadowReport } from '../../core/shadowReport.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { invalidInput, requireObject } from '../validate.js';

const MOST_TRIPS = 5000; // of the chosen time, the newest ones
const FIELDS = ['from', 'to', 'type', 'severity', 'area', 'offset'];

/** Checks what the visitor wants to see. Everything is optional. */
export function parseFilters(query, now = new Date()) {
  const { from, to, type, severity, area, offset } = requireObject({ ...query }, FIELDS);
  const oneOf = (value, allowed, field) => {
    if (value !== undefined && !allowed.includes(value)) throw invalidInput(`${field} must be one of ${allowed.join(', ')}`);
    return value;
  };
  const time = (value, field) => {
    const date = typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) throw invalidInput(`${field} must be a time like 2026-12-30T00:00:00Z`);
    return date;
  };
  const range = { from: from === undefined ? null : time(from, 'from'), to: to === undefined ? now : time(to, 'to') };
  if (range.from && range.from >= range.to) throw invalidInput('from must be before to');
  // Minutes between local time and UTC, as JavaScript gives them: India is -330.
  if (offset !== undefined && !(/^-?\d{1,3}$/.test(offset) && Math.abs(offset) <= 840)) throw invalidInput('offset must be minutes from -840 to 840');
  return {
    ...range,
    offsetMinutes: Number(offset ?? 0),
    filter: {
      type: oneOf(type, Object.keys(SPECIALTY_FOR_TYPE), 'type'),
      severity: severity === undefined ? undefined : Number(oneOf(severity, Object.keys(SEVERITIES), 'severity')),
      area: oneOf(area, AREAS, 'area'),
    },
  };
}

export function analyticsRoutes({ analytics, graph, runner, missedCalls, shadow = false }) {
  const router = Router();
  router.use(allow('admin', 'dispatcher'));

  router.get('/summary', async (req, res) => {
    const [trips, races] = await Promise.all([analytics.tripSummary(), analytics.raceSummary()]);
    res.json({ trips, races });
  });

  const fleet = () => runner.getWorld().ambulances.map(({ id, code }) => ({ id, code }));

  router.get('/report', async (req, res) => {
    const { from, to, offsetMinutes, filter } = parseFilters(req.query);
    const [trips, before] = await Promise.all([
      analytics.listTrips({ from, to, limit: MOST_TRIPS }),
      from && analytics.listTrips({ from: new Date(2 * from - to), to: from, limit: MOST_TRIPS }),
    ]);
    // If trips are left out, a comparison would not be fair.
    const complete = trips.length < MOST_TRIPS && (before?.length ?? 0) < MOST_TRIPS;
    res.json({
      ...tripReport(graph, { trips, before: complete ? before : null, fleet: fleet(), filter, from, to, offsetMinutes }),
      limited: trips.length === MOST_TRIPS ? MOST_TRIPS : null,
    });
  });

  // What the shadow pilot has shown. `active` tells the page whether this server watches real ambulances.
  router.get('/shadow', async (req, res) => {
    if (!shadow) {
      res.json({ active: false });
      return;
    }
    const { from, to } = parseFilters(req.query);
    const [calls, missed] = await Promise.all([analytics.listShadowCalls({ from, to, limit: MOST_TRIPS }), missedCalls.list({ from, to })]);
    res.json({ active: true, from, to, ...shadowReport({ calls, missed }), limited: calls.length === MOST_TRIPS ? MOST_TRIPS : null });
  });

  router.get('/trips', async (req, res) => {
    const { from, to, filter } = parseFilters(req.query);
    res.json(tripRows(graph, { trips: await analytics.listTrips({ from, to, limit: MOST_TRIPS }), fleet: fleet(), filter }));
  });

  router.get('/model', async (req, res) => {
    const model = await analytics.latestModel();
    if (!model) throw new HttpError(404, 'NO_MODEL', 'No predictions are loaded. Run "npm run load:predictions".');
    res.json(model);
  });

  return router;
}
