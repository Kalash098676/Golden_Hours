import { createGraph } from '../src/core/routing/graph.js';

// A small one-way square: a -> b -> c -> d -> a.
// Each side is about 111 m at 36 km/h (10 m/s), so about 11.1 seconds.
const corners = { a: [0, 0], b: [0, 0.001], c: [0.001, 0.001], d: [0.001, 0] };
export const makeEdge = (from, to, speedKmh = 36) => ({
  id: `${from}${to}`, from, to, length: 111, speedKmh, roadType: 'primary', name: '',
  geometry: [corners[from], corners[to]],
});

export const squareData = () => ({
  nodes: Object.entries(corners).map(([id, [lat, lon]]) => ({ id, lat, lon, signal: false })),
  edges: [makeEdge('a', 'b'), makeEdge('b', 'c'), makeEdge('c', 'd'), makeEdge('d', 'a')],
});
export const squareGraph = () => createGraph(squareData());
export const LOOP = ['ab', 'bc', 'cd', 'da'];
