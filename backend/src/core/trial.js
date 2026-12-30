// One simulated patient, handled in the usual way and in GoldenHour's way, for
// visitors of the home page. Both get the same patient, traffic and signals.

import { blockOf } from './demand.js';
import { slowEverywhere, HEAVY } from './dayStudy.js';
import { DEFAULT_CORRIDOR } from './engine.js';
import { tripWorld } from './race.js';
import { recordRace, roundPosition } from './replay.js';
import { astar, dijkstra, secondsTo } from './routing/search.js';
import { travelTimesNow } from './traffic/travelTimes.js';

/** The slowdown by hour is learned from simulated traffic. "Heavy" adds the same factor as the experiment. */
export const TRAFFIC = {
  quiet: { hour: 3, slowdown: 1 },
  usual: { hour: 14, slowdown: 1 },
  heavy: { hour: 18, slowdown: HEAVY.multiplier },
};
const DAY_TYPE = 'weekday';

/**
 * @param {object} city  { ambulances, hospitals, signals }
 * @param {object} waitingSpots  data/waitingSpots.json
 * @param {{ nodeId: string, type: string, traffic: string, seed: number }} choice
 * @returns {{ patient, usual, planned, search }}  for each way: its trip, waiting spots and drives to the patient.
 *   usual:   ambulances wait at hospitals, normal signals
 *   planned: ambulances wait where calls are expected at this hour, green corridor
 */
export function runTrial(graph, city, waitingSpots, { nodeId, type, traffic, seed }) {
  if (!Object.hasOwn(TRAFFIC, traffic)) throw new Error(`Unknown traffic ${traffic}`);
  const { hour, slowdown } = TRAFFIC[traffic];
  const count = city.ambulances.length;
  const layouts = {
    usual: Array.from({ length: count }, (_, i) => city.hospitals[i % city.hospitals.length].nodeId),
    planned: waitingSpots.spots[DAY_TYPE][blockOf(hour)][count - 1],
  };
  const inputFor = (spots) => ({
    seed, nodeId, type, severity: 1, hospitals: city.hospitals, signals: city.signals,
    ambulances: city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: spots[i] })),
    clock: { dayType: DAY_TYPE, startSeconds: hour * 3600 },
    congestion: slowdown > 1 ? slowEverywhere(graph, slowdown) : [],
  });
  const cost = travelTimesNow(graph, tripWorld(graph, inputFor(layouts.usual), DEFAULT_CORRIDOR));
  const drives = secondsTo(graph, nodeId, cost);
  const place = (id) => roundPosition([graph.nodes.get(id).lat, graph.nodes.get(id).lon]);

  const wayOf = (spots, side) => ({
    ...recordRace(graph, inputFor(spots))[side],
    // How long each ambulance would need, without waiting at red lights. The closest one is sent.
    options: spots.map((spot, i) => ({ code: city.ambulances[i].code, position: place(spot), seconds: drives.get(spot) ?? null }))
      .sort((a, b) => (a.seconds ?? Infinity) - (b.seconds ?? Infinity) || (a.code < b.code ? -1 : 1)),
  });
  const [closest] = [...layouts.planned].sort((a, b) => (drives.get(a) ?? Infinity) - (drives.get(b) ?? Infinity));
  return {
    patient: { position: place(nodeId), type },
    usual: wayOf(layouts.usual, 'normal'),
    planned: wayOf(layouts.planned, 'corridor'),
    // The same quickest route, found by both methods.
    search: { places: graph.nodes.size, dijkstra: dijkstra(graph, closest, nodeId, cost)?.nodesVisited, astar: astar(graph, closest, nodeId, cost)?.nodesVisited },
  };
}
