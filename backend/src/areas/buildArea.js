// Everything that is slow about a new map: download the roads, build the graph, and find what the area needs from it.
// Pure apart from the download, so tests give made-up answers.

import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { createGraph, findNearestNode } from '../core/routing/graph.js';
import { widen } from './geometry.js';
import { graphFrom, importRoads } from './osm.js';
import { readRoads } from './uploadedRoads.js';

const MOST_MB = 60; // unpacked. Far more than 5 km around the middle of Delhi or Mumbai

/** A two-way road is saved once for each direction, but it is one road. */
export function countRoads(graph) {
  const oneWay = [...graph.edges.values()].filter((edge) => edge.oneWay).length;
  return oneWay + Math.round((graph.edges.size - oneWay) / 2);
}

/**
 * Where everything is when a map is built again. An ambulance that an admin has moved is at its crossing of the old map,
 * and not where it was registered.
 */
async function placesNow(places, { file, nodeIds }) {
  const { nodes } = JSON.parse((await promisify(gunzip)(file)).toString('utf8'));
  const old = new Map(nodes.map((node) => [node.id, node]));
  return places.map((place, i) => {
    const node = old.get(nodeIds[i]);
    if (!node || (place && findNearestNode({ nodes: old }, place).node === node)) return place;
    return [node.lat, node.lon];
  });
}

/**
 * @param {object} input.bbox  the box around the service area
 * @param {number} [input.marginKm]  roads are also needed just outside, because the fastest way can lead there
 * @param {(number[] | null)[]} input.places  where the hospital and its ambulances are
 * @param {{ file: Buffer, nodeIds: string[] }} [input.before]  the old map, and the crossing of each place on it
 * @param {Uint8Array} [input.roads]  what a browser has downloaded, see uploadedRoads.js. Without it, they are downloaded here
 * @returns {Promise<{ file: Buffer, nodeCount: number, roadCount: number, turnRules: object, signals: object[], nearest: { nodeId: string, meters: number }[] }>}
 */
export async function buildArea({ bbox, marginKm = 0, places, before, roads }, options) {
  const wanted = before ? await placesNow(places, before) : places;
  const box = widen(bbox, marginKm);
  const data = roads ? graphFrom(await readRoads(roads, box), box) : await importRoads(box, options);
  const text = JSON.stringify(data);
  if (text.length > MOST_MB * 1e6) throw new Error('This map is too large');
  const graph = createGraph(data);
  return {
    file: await promisify(gzip)(text),
    nodeCount: graph.nodes.size,
    roadCount: countRoads(graph),
    turnRules: data.turnRules,
    signals: graph.junctions.list.map(({ id, name }) => ({ id, name })),
    nearest: wanted.map((place) => {
      const found = place && findNearestNode(graph, place);
      return { nodeId: found?.node.id ?? null, meters: Math.round(found?.distance ?? Infinity) };
    }),
  };
}
