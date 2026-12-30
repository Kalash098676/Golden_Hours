import { createGraph } from '../../../backend/src/core/routing/graph.js';
import { createRng } from '../../../backend/src/core/rng.js';
import { buildSeedData } from '../../../backend/src/core/seedData.js';
import { cityFromSeed } from '../../../backend/src/core/story.js';
import { predictionsByEdge } from '../../../backend/src/core/traffic/travelTimes.js';
import { runTrial } from '../../../backend/src/core/trial.js';
import { requireNodeNear } from '../../../backend/src/http/validate.js';

const CITY_SEED = 42; // the same city as in the demo and the experiments

/** @returns {(choice: { traffic, type, seed, position?: number[] }) => object} without a position, the seed picks a place */
export function createTrials({ graphData, predictions, hospitals, waitingSpots }) {
  const graph = createGraph(graphData, predictionsByEdge(predictions));
  const city = cityFromSeed(buildSeedData(graph, hospitals, CITY_SEED));
  const places = [...graph.nodes.keys()];
  return ({ position, ...choice }) => {
    const nodeId = position ? requireNodeNear(graph, position, 'position').id : createRng(choice.seed).pick(places);
    return runTrial(graph, city, waitingSpots, { ...choice, nodeId });
  };
}
