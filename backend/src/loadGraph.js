import { readFile } from 'node:fs/promises';
import { checkPredictions } from './checkPredictions.js';
import { createGraph } from './core/routing/graph.js';
import { predictionsByEdge } from './core/traffic/travelTimes.js';

/** Reads a JSON file from backend/data. */
export async function readDataFile(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
}

export async function loadGraph(predictions) {
  return createGraph(await readDataFile('graph.json'), predictions);
}

/** The graph with the predictions saved by the Python model, without a database. */
export async function loadGraphWithPredictions() {
  const predictions = JSON.parse(await readFile(new URL('../../ml/output/predictions.json', import.meta.url), 'utf8'));
  checkPredictions(await loadGraph(), predictions);
  return loadGraph(predictionsByEdge(predictions));
}
