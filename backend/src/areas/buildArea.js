// Everything that is slow about a new map: download the roads, build the graph, and find what the area needs from it.
// Pure apart from the download, so tests give made-up answers.

import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createGraph, findNearestNode } from '../core/routing/graph.js';
import { importRoads } from './osm.js';

const MOST_MB = 60; // unpacked. Far more than 5 km around the middle of Delhi or Mumbai

/**
 * @param {number[][]} input.places  where the hospital and its ambulances are
 * @returns {Promise<{ file: Buffer, nodeCount: number, roadCount: number, signals: object[], nearest: { nodeId: string, meters: number }[] }>}
 */
export async function buildArea({ bbox, places }, options) {
  const data = await importRoads(bbox, options);
  const text = JSON.stringify(data);
  if (text.length > MOST_MB * 1e6) throw new Error('This map is too large');
  const graph = createGraph(data);
  const oneWay = data.edges.filter((edge) => edge.oneWay).length;
  return {
    file: await promisify(gzip)(text),
    nodeCount: graph.nodes.size,
    roadCount: oneWay + Math.round((graph.edges.size - oneWay) / 2), // a two-way road is saved once for each direction
    signals: graph.junctions.list.map(({ id, name }) => ({ id, name })),
    nearest: places.map((place) => {
      const found = findNearestNode(graph, place);
      return { nodeId: found?.node.id ?? null, meters: Math.round(found?.distance ?? Infinity) };
    }),
  };
}
