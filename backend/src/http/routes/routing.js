import { Router } from 'express';
import { pathGeometry } from '../../core/routing/graph.js';
import { astar, dijkstra } from '../../core/routing/search.js';
import { travelTimesNow } from '../../core/traffic/travelTimes.js';
import { allow } from '../auth.js';
import { HttpError } from '../errors.js';
import { requireNodeNear, requireObject } from '../validate.js';

const RUNS = 11;

/** Runs a search several times. The median ignores one-off slow runs. */
function measure(search, ...args) {
  const times = [];
  let result;
  for (let i = 0; i < RUNS; i++) {
    const start = performance.now();
    result = search(...args);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  return { result, runtimeMs: Number(times[Math.floor(RUNS / 2)].toFixed(3)) };
}

export function routingRoutes({ graph, runner }) {
  const router = Router();
  router.post('/compare', allow('admin', 'dispatcher'), (req, res) => {
    const { from, to } = requireObject(req.body, ['from', 'to']);
    const start = requireNodeNear(graph, from, 'from');
    const goal = requireNodeNear(graph, to, 'to');
    const summary = ({ result, runtimeMs }) => ({
      nodesVisited: result.nodesVisited,
      runtimeMs,
      seconds: result.seconds,
      meters: result.meters,
    });
    const cost = travelTimesNow(graph, runner.getWorld()); // include current traffic
    const plain = measure(dijkstra, graph, start.id, goal.id, cost);
    if (!plain.result) throw new HttpError(409, 'NO_ROUTE', 'No road that an ambulance may use leads there');
    const guided = measure(astar, graph, start.id, goal.id, cost);
    res.json({
      dijkstra: summary(plain),
      astar: summary(guided),
      totalNodes: graph.nodes.size,
      path: pathGeometry(graph, guided.result.edgeIds),
    });
  });
  return router;
}
