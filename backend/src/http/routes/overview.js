// What an admin sees first: the live city, all saved emergencies, and the
// health of the server. Every number is counted at the moment of the request.

import { Router } from 'express';
import { canDispatch } from '../../core/duty.js';
import { allow } from '../auth.js';

/** The part that comes from the running simulation. */
export function liveOverview(world) {
  const count = (list, test) => list.filter(test).length;
  return {
    ambulances: {
      total: world.ambulances.length,
      free: count(world.ambulances, canDispatch),
      onTrip: count(world.ambulances, ({ status }) => status !== 'AVAILABLE'),
    },
    emergencies: {
      open: world.emergencies.length,
      waiting: count(world.emergencies, ({ status }) => status === 'WAITING'),
      critical: count(world.emergencies, ({ severity }) => severity === 1),
    },
    beds: {
      free: world.hospitals.reduce((sum, { freeBeds }) => sum + freeBeds, 0),
      total: world.hospitals.reduce((sum, { totalBeds }) => sum + totalBeds, 0),
    },
  };
}

/** @param {() => number} deps.countClients  open live connections */
export function overviewRoutes({ runner, analytics, pingDb, countClients = () => 0 }) {
  const router = Router();
  router.get('/', allow('admin'), async (req, res) => {
    const [saved, trips, databaseMs] = await Promise.all([
      analytics.emergencyCounts(), analytics.tripSummary(), timeOf(pingDb),
    ]);
    res.json({
      live: liveOverview(runner.getWorld()),
      saved: { ...saved, averageResponseSeconds: trips.averageResponseSeconds },
      system: {
        databaseMs, // null: the database did not answer
        clients: countClients(),
        upSeconds: Math.round(process.uptime()),
        memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      },
    });
  });
  return router;
}

async function timeOf(action) {
  const start = performance.now();
  return action().then(() => Math.round(performance.now() - start), () => null);
}
