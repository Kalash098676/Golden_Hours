import { createGraph } from '../src/core/routing/graph.js';

// A small square: a -> b -> c -> d -> a. Each side is about 111 m, at 36 km/h (10 m/s).
const corners = { a: [0, 0], b: [0, 0.001], c: [0.001, 0.001], d: [0.001, 0] };
const side = (from, to) => ({
  id: `${from}${to}`, from, to, length: 111, speedKmh: 36, roadType: 'primary', name: '',
  geometry: [corners[from], corners[to]],
});

export const squareData = () => ({
  nodes: Object.entries(corners).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: false })),
  edges: [side('a', 'b'), side('b', 'c'), side('c', 'd'), side('d', 'a')],
});
export const squareGraph = () => createGraph(squareData());
export const LOOP = ['ab', 'bc', 'cd', 'da'];
