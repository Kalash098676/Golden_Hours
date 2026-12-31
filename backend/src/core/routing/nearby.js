// Finds the roads close to a place without looking at every road of the map.

const CELL_DEGREES = 0.003; // about 330 m
const METERS_PER_DEGREE = 111_195;
const MARGIN_DEGREES = 0.003; // a phone at the edge of the map still belongs to it

const grids = new WeakMap(); // graph -> Map of "row,column" -> its roads

function gridOf(graph) {
  let cells = grids.get(graph);
  if (cells) return cells;
  cells = new Map();
  for (const edge of graph.edges.values()) {
    const keys = new Set();
    for (let i = 1; i < edge.geometry.length; i++) {
      // Every cell that the box around this piece touches. That can be too many cells, but never too few.
      const [[lat1, lon1], [lat2, lon2]] = [edge.geometry[i - 1], edge.geometry[i]];
      forCells(Math.min(lat1, lat2), Math.min(lon1, lon2), Math.max(lat1, lat2), Math.max(lon1, lon2), (key) => keys.add(key));
    }
    for (const key of keys) {
      if (cells.has(key)) cells.get(key).push(edge);
      else cells.set(key, [edge]);
    }
  }
  grids.set(graph, cells);
  return cells;
}

function forCells(south, west, north, east, visit) {
  const cell = (degrees) => Math.floor(degrees / CELL_DEGREES);
  for (let row = cell(south); row <= cell(north); row++) {
    for (let column = cell(west); column <= cell(east); column++) visit(`${row},${column}`);
  }
}

/** All roads within this distance, and some that are a little farther. */
export function edgesNear(graph, [lat, lon], meters) {
  const cells = gridOf(graph);
  const north = meters / METERS_PER_DEGREE;
  const east = north / Math.max(0.01, Math.cos((lat * Math.PI) / 180));
  const found = new Set();
  forCells(lat - north, lon - east, lat + north, lon + east, (key) => cells.get(key)?.forEach((edge) => found.add(edge)));
  return [...found];
}

/** The box around the whole map: [south, west, north, east]. */
export function serviceAreaOf(graph) {
  const [lats, lons] = ['lat', 'lon'].map((key) => [...graph.nodes.values()].map((node) => node[key]));
  const [low, high] = [(list) => list.reduce((a, b) => Math.min(a, b)) - MARGIN_DEGREES, (list) => list.reduce((a, b) => Math.max(a, b)) + MARGIN_DEGREES];
  return [low(lats), low(lons), high(lats), high(lons)];
}

export const isInside = ([south, west, north, east], [lat, lon]) => lat >= south && lat <= north && lon >= west && lon <= east;
