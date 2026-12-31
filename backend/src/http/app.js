import express from 'express';
import { createSessions } from '../auth/sessions.js';
import { auditRoutes, recordChanges } from './audit.js';
import { authenticate, authRoutes } from './auth.js';
import { allowOrigins } from './cors.js';
import { errorHandler, notFound } from './errors.js';
import { limitRequests } from './rateLimit.js';
import { followRequests } from './requestLog.js';
import { trackerRoutes } from './routes/tracker.js';
import { createTrackers } from '../sim/trackers.js';
import { refuseInstructions } from './shadow.js';
import { roadShapes } from './roadShapes.js';
import { analyticsRoutes } from './routes/analytics.js';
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

/**
 * Builds the Express app. Everything it needs is passed in, so it is easy to test.
 * @param {object} allDeps  graph, runner, raceRunner, phones, tokens or sessions, recordCongestion, pingDb, allowedOrigins
 *   and the repositories: users, registrations, ambulances, hospitals, signals, decisions,
 *   emergencies, races, analytics
 * @param {object} [allDeps.audit]  { record(entry), list({ limit, before }) }
 * @param {object} [allDeps.requestLimit]  { max, windowMs } for each visitor
 */
export function createApp(allDeps) {
  const deps = { audit: NO_AUDIT, behindProxy: false, isSavingLate: () => false, ...allDeps, sessions: allDeps.sessions ?? createSessions({ tokens: allDeps.tokens }) };
  deps.trackers ??= createTrackers(deps);
  const roads = roadShapes(deps.graph);
  const app = express();
  app.disable('x-powered-by');
  app.use(followRequests(deps.requestLog));
  app.use(securityHeaders({ https: deps.behindProxy }));
  app.use(allowOrigins(deps.allowedOrigins));
  if (deps.mayDecide) app.use('/api/tracker', requireLeading(deps.mayDecide));
  app.use('/api/tracker', trackerRoutes(deps)); // it has its own secret and limits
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
  app.use('/api/phone', phoneRoutes(deps));

  app.use('/api/registrations', registrationRoutes(deps));

  // Every route below needs a valid token. Each one then checks the role.
  app.use('/api', authenticate(deps.sessions));
  if (deps.shadow) app.use('/api', refuseInstructions);
  app.use('/api', limitToHospital);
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
  app.use('/api/registrations', registrationAdminRoutes(deps));
  app.use('/api', signalRoutes(deps));
  app.use('/api', fleetRoutes(deps));
  app.use('/api', cityRoutes({ ...deps, roads }));

  app.use(notFound);
  app.use(errorHandler(deps.onServerError));
  return app;
}
