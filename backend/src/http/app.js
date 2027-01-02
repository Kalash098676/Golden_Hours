import express, { Router } from 'express';
import { DEFAULT_AREA } from '../areas/geometry.js';
import { areaOf, releaseAfter } from '../areas/manager.js';
import { createSessions } from '../auth/sessions.js';
import { auditRoutes, recordChanges } from './audit.js';
import { authenticate, authRoutes } from './auth.js';
import { allowOrigins } from './cors.js';
import { errorHandler, HttpError, notFound } from './errors.js';
import { limitRequests } from './rateLimit.js';
import { followRequests } from './requestLog.js';
import { trackerRoutes } from './routes/tracker.js';
import { createTrackers } from '../sim/trackers.js';
import { refuseInstructions } from './shadow.js';
import { roadShapes } from './roadShapes.js';
import { areaAdminRoutes, areaRoutes } from './routes/areas.js';
import { analyticsRoutes } from './routes/analytics.js';
import { bookingRoutes } from './routes/booking.js';
import { clientErrorRoutes } from './routes/clientErrors.js';
import { cityRoutes } from './routes/city.js';
import { coverageRoutes } from './routes/coverage.js';
import { driverRoutes } from './routes/driver.js';
import { emergencyRoutes } from './routes/emergencies.js';
import { fleetRoutes } from './routes/fleet.js';
import { hospitalRoutes } from './routes/hospital.js';
import { overviewRoutes } from './routes/overview.js';
import { phoneAdminRoutes, phoneRoutes } from './routes/phones.js';
import { raceRoutes } from './routes/races.js';
import { registrationAdminRoutes, registrationRoutes } from './routes/registrations.js';
import { routingRoutes } from './routes/routing.js';
import { signalRoutes } from './routes/signals.js';
import { simulationRoutes } from './routes/simulation.js';
import { trafficRoutes } from './routes/traffic.js';
import { userRoutes } from './routes/users.js';
import { limitToHospital } from './scope.js';
import { requireLeading } from './standby.js';
import { securityHeaders } from './securityHeaders.js';

const NO_AUDIT = { record() {}, list: async () => [] };

/** Without other areas: everything that was passed in belongs to the one that is part of the program. */
function onlyArea(deps) {
  const area = { id: DEFAULT_AREA, name: 'Indiranagar', centre: null, bbox: null, status: 'READY', builtIn: true };
  return {
    areaRecords: { findById: async (id) => (id === DEFAULT_AREA ? area : null), listAll: async () => [area], move: async () => null },
    areas: { enter: async () => ({ runtime: deps, release() {} }), get: () => deps, list: () => [deps] },
  };
}

/** New logins belong to the area of whoever makes them, and an admin sees the logins of the area on the screen. */
const usersIn = (users, areaId) => ({
  ...users,
  insert: (user) => users.insert(user.role === 'admin' ? user : { areaId, ...user }),
  listAll: async () => (await users.listAll()).filter((user) => user.role === 'admin' || (user.areaId ?? DEFAULT_AREA) === areaId),
});

// The routers of one running area. Each of them gets only what belongs to this area, so no route can reach another one.
const ROUTERS = {
  tracker(deps) {
    const app = Router();
    app.use('/api/tracker', trackerRoutes(deps)); // it has its own secret and limits
    return app;
  },
  phone(deps) {
    const app = Router();
    app.use('/api/phone', phoneRoutes(deps));
    return app;
  },
  register(deps) {
    const app = Router();
    app.use('/api/registrations', registrationRoutes(deps));
    return app;
  },
  decide(deps) {
    const app = Router();
    app.use('/api/registrations', recordChanges(deps.audit));
    app.use('/api/registrations', registrationAdminRoutes(deps));
    app.use('/api/areas', recordChanges(deps.audit));
    app.use('/api/areas', areaAdminRoutes(deps));
    return app;
  },
  work(deps) {
    const app = Router();
    const roads = roadShapes(deps.graph);
    app.use('/api', recordChanges(deps.audit));
    app.use('/api/audit', auditRoutes(deps));
    app.use('/api/simulation', simulationRoutes(deps));
    app.use('/api/emergencies', emergencyRoutes(deps));
    app.use('/api/driver', driverRoutes(deps));
    app.use('/api/hospital', hospitalRoutes(deps));
    app.use('/api/routes', routingRoutes(deps));
    app.use('/api/traffic', trafficRoutes({ ...deps, roads }));
    app.use('/api/coverage', coverageRoutes({ ...deps, roads }));
    app.use('/api/races', raceRoutes(deps));
    app.use('/api/analytics', analyticsRoutes(deps));
    app.use('/api/overview', overviewRoutes(deps));
    app.use('/api/users', userRoutes(deps));
    app.use('/api/phones', phoneAdminRoutes(deps));
    app.use('/api', signalRoutes(deps));
    app.use('/api', fleetRoutes(deps));
    app.use('/api', cityRoutes({ ...deps, roads }));
    return app;
  },
};

/**
 * Builds the Express app. Everything it needs is passed in, so it is easy to test.
 * @param {object} allDeps  tokens or sessions, users, registrations, pingDb, allowedOrigins, and what belongs to an area:
 *   graph, runner, raceRunner, phones, recordCongestion and the repositories ambulances, hospitals, signals, decisions,
 *   emergencies, races, analytics, audit
 * @param {object} [allDeps.areas]  the manager of many areas, see areas/manager.js. What belongs to an area then comes from there
 * @param {object} [allDeps.areaRecords]  the repository of areas, together with areas
 * @param {object} [allDeps.requestLimit]  { max, windowMs } for each visitor
 */
export function createApp(allDeps) {
  const deps = { audit: NO_AUDIT, behindProxy: false, isSavingLate: () => false, ...allDeps, sessions: allDeps.sessions ?? createSessions({ tokens: allDeps.tokens }) };
  if (!deps.areas) {
    deps.trackers ??= createTrackers(deps);
    Object.assign(deps, onlyArea(deps));
  }
  const { areas } = deps;

  const made = new WeakMap(); // running area -> its routers
  function routerOf(runtime, kind) {
    if (!made.has(runtime)) made.set(runtime, { deps: runtime === deps ? deps : { ...deps, ...runtime, users: usersIn(deps.users, runtime.id) } });
    const entry = made.get(runtime);
    return (entry[kind] ??= ROUTERS[kind](entry.deps));
  }
  /** What belongs to no area is done by the built-in one. */
  const byMainArea = (kind) => (req, res, next) => {
    const main = areas.get(DEFAULT_AREA);
    if (main) routerOf(main, kind)(req, res, next);
    else next(new HttpError(503, 'AREA_DOWN', 'The server is just starting again. Try again in a moment.'));
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(followRequests(deps.requestLog));
  app.use(securityHeaders({ https: deps.behindProxy }));
  app.use(allowOrigins(deps.allowedOrigins));
  if (deps.mayDecide) app.use('/api/tracker', requireLeading(deps.mayDecide));
  app.use('/api/tracker', fromRoot(byMainArea('tracker')));
  app.use(limitRequests({ ...deps.requestLimit, behindProxy: deps.behindProxy, verify: deps.sessions.verify }));
  app.use(express.json({ limit: '20kb' }));

  // Public: nothing else works without a login. A phone needs the secret code of its link.
  app.get('/api/health', async (req, res) => {
    const dbOk = await deps.pingDb().then(() => true, () => false);
    const saving = !deps.isSavingLate();
    res.status(dbOk && saving ? 200 : 503).json({ server: 'ok', database: dbOk ? 'ok' : 'unavailable', calls: saving ? 'saved' : 'not saved' });
  });
  // For the host, which restarts a server that fails this. A restart does not repair a database, and it would lose calls.
  app.get('/api/alive', (req, res) => res.json({ server: 'ok' }));
  if (deps.mayDecide) app.use('/api', requireLeading(deps.mayDecide));
  // For a load balancer in front of two servers: only the one that leads answers with 200.
  app.get('/api/ready', (req, res) => res.json({ server: 'ok' }));
  app.use('/api/client-errors', clientErrorRoutes(deps));
  app.use('/api/auth', authRoutes(deps));
  // The secret code of a phone belongs to one area. An unknown code is refused by the built-in one.
  app.use('/api/phone', fromRoot((req, res, next) => {
    const code = req.body?.code;
    const runtime = typeof code === 'string' && areas.list().find(({ phones }) => phones?.has?.(code));
    if (runtime) routerOf(runtime, 'phone')(req, res, next);
    else byMainArea('phone')(req, res, next);
  }));
  app.use('/api/registrations', fromRoot(byMainArea('register')));
  app.use('/api/booking', bookingRoutes(deps)); // the code of a hospital's link says which area it is for

  // Every route below needs a valid token. Each one then checks the role.
  app.use('/api', authenticate(deps.sessions));
  if (deps.shadow) app.use('/api', refuseInstructions);
  app.use('/api', limitToHospital);
  app.use('/api/area', areaRoutes(deps));
  app.use(['/api/registrations', '/api/areas'], fromRoot(byMainArea('decide')));
  // The area comes from the signed login. Only an admin may ask for another one, see areaOf().
  app.use('/api', fromRoot(async (req, res, next) => {
    const { runtime, release } = await areas.enter(areaOf(req.user, req.get('x-area')));
    releaseAfter(res, release);
    routerOf(runtime, 'work')(req, res, next);
  }));

  app.use(notFound);
  app.use(errorHandler(deps.onServerError));
  return app;
}

/** Express takes the prefix away from the address. The routers of an area want the whole one. */
const fromRoot = (handler) => (req, res, next) => {
  const { url, baseUrl } = req;
  req.url = req.originalUrl;
  req.baseUrl = '';
  return handler(req, res, (error) => { Object.assign(req, { url, baseUrl }); next(error); });
};
