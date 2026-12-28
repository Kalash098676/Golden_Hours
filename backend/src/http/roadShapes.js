/**
 * One entry per road segment, for drawing. A two-way road is two edges but
 * only one line on the map.
 * @returns {{geometry: number[][], edges: object[]}[]}
 */
export function roadShapes(graph) {
  const byShape = new Map();
  for (const edge of graph.edges.values()) {
    const existing = byShape.get(JSON.stringify(edge.geometry.toReversed()));
    if (existing) existing.edges.push(edge);
    else byShape.set(JSON.stringify(edge.geometry), { geometry: edge.geometry, edges: [edge] });
  }
  return [...byShape.values()];
}
