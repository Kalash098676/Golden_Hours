// Turns raw signal points into junctions. OpenStreetMap often marks one big
// crossing with several signal points (one per lane or direction), but they
// must work together, so nearby points become one junction.
//
// Each junction has two phases. Phase 0 is the main road's direction and
// phase 1 is everything that crosses it. Only one phase is green at a time.

import { bearingDegrees, distanceMeters } from '../geo.js';
import { locateOnEdge } from '../movement.js';

const GROUP_DISTANCE_M = 45;
const EDGE_MARGIN_M = 5;
const METERS_PER_DEGREE = 111_000; // of latitude, a little less than it is
export const PHASE_COUNT = 2;

const ROAD_RANK = ['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street'];
const rankOf = (edge) => {
  const rank = ROAD_RANK.indexOf(edge.roadType.replace('_link', ''));
  return rank === -1 ? 0 : rank; // bigger roads than "primary" also come first
};

/**
 * @returns {{list: object[], byId: Map, byNode: Map<string, string>,
 *   entries: Map<string, {junctionId: string, phase: number}>}}
 *   entries: the edges that lead INTO a junction, where vehicles stop at red.
 */
export function buildJunctions(graph) {
  const list = groupSignals([...graph.nodes.values()].filter((node) => node.signal)).map(describeGroup);
  const byNode = nodesInside(graph, list);
  const entries = new Map();
  const leadingInto = new Map(list.map(({ id }) => [id, []])); // one look at every road, also on a large map
  for (const edge of graph.edges.values()) {
    const id = byNode.get(edge.to);
    if (id && byNode.get(edge.from) !== id) leadingInto.get(id).push(edge);
  }

  for (const junction of list) {
    const incoming = leadingInto.get(junction.id);
    incoming.sort((a, b) => rankOf(a) - rankOf(b) || b.length - a.length || (a.id < b.id ? -1 : 1));
    const mainAxis = incoming.length > 0 ? approachBearing(incoming[0]) : 0;
    junction.approaches = incoming.map((edge) => {
      const phase = axisDifference(approachBearing(edge), mainAxis) <= 45 ? 0 : 1;
      entries.set(edge.id, { junctionId: junction.id, phase });
      return { edgeId: edge.id, phase };
    });
    const names = [...new Set(incoming.map((edge) => edge.name).filter(Boolean))];
    junction.name = names.slice(0, 2).join(' / ') || 'Unnamed junction';
  }
  return { list, byId: new Map(list.map((junction) => [junction.id, junction])), byNode, entries };
}

/** Puts signals in the same group if a chain of short hops connects them. */
function groupSignals(signals) {
  const remaining = new Set(signals);
  const groups = [];
  for (const first of signals) {
    if (!remaining.delete(first)) continue;
    const group = [first];
    for (const member of group) { // the group grows while we loop over it
      for (const other of remaining) {
        if (distanceMeters([member.lat, member.lon], [other.lat, other.lon]) <= GROUP_DISTANCE_M) {
          remaining.delete(other);
          group.push(other);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

function describeGroup(group) {
  const average = (key) => group.reduce((sum, node) => sum + node[key], 0) / group.length;
  const position = [average('lat'), average('lon')];
  const reach = Math.max(...group.map((node) => distanceMeters(position, [node.lat, node.lon])));
  return {
    id: `J${group.map((node) => node.id).sort()[0]}`,
    position,
    radius: reach + EDGE_MARGIN_M,
  };
}

/** Every road node within a junction's circle belongs to that junction. */
function nodesInside(graph, junctions) {
  const byNode = new Map();
  for (const node of graph.nodes.values()) {
    let nearest = Infinity;
    for (const { id, position, radius } of junctions) {
      if (Math.abs(position[0] - node.lat) * METERS_PER_DEGREE > radius) continue; // too far north or south already
      const distance = distanceMeters(position, [node.lat, node.lon]);
      if (distance <= radius && distance < nearest) {
        nearest = distance;
        byNode.set(node.id, id);
      }
    }
  }
  return byNode;
}

/** Direction of travel over the last 20 m, ignoring small bends before that. */
function approachBearing(edge) {
  const { position } = locateOnEdge(edge, Math.max(0, edge.length - 20));
  return bearingDegrees(position, edge.geometry.at(-1));
}

/** Angle between two roads. Opposite directions count as the same road. */
function axisDifference(a, b) {
  const difference = Math.abs(a - b) % 180;
  return Math.min(difference, 180 - difference);
}
