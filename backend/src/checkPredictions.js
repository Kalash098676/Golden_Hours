/** Throws if the Python output does not fit the road graph. */
export function checkPredictions(graph, { modelVersion, results, segments }) {
  if (typeof modelVersion !== 'string' || !Array.isArray(results) || !Array.isArray(segments)) {
    throw new Error('predictions.json needs modelVersion, results and segments');
  }
  const seen = new Set();
  for (const { edgeId, weekday, weekend } of segments) {
    if (!graph.edges.has(edgeId)) throw new Error(`Road ${edgeId} is not in graph.json. Train the model again.`);
    for (const hours of [weekday, weekend]) {
      if (!Array.isArray(hours) || hours.length !== 24 || !hours.every((value) => Number.isFinite(value) && value > 0)) {
        throw new Error(`Road ${edgeId} needs 24 positive numbers per day type`);
      }
    }
    seen.add(edgeId);
  }
  if (seen.size !== graph.edges.size) {
    throw new Error(`Predictions cover ${seen.size} of ${graph.edges.size} roads. Train the model again.`);
  }
}
