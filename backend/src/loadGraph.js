import { readFile } from 'node:fs/promises';
import { createGraph } from './core/routing/graph.js';

/** Reads a JSON file from backend/data. */
export async function readDataFile(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}`, import.meta.url), 'utf8'));
}

export async function loadGraph(predictions) {
  return createGraph(await readDataFile('graph.json'), predictions);
}
