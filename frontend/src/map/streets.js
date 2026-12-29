// Names for the drawn map: one label per main road, on its longest straight piece.

/** Length and direction of a line, in the map's own shape (a degree east is shorter than one north). */
function measure([start, end]) {
  const x = (end[1] - start[1]) * Math.cos((start[0] * Math.PI) / 180);
  const y = end[0] - start[0];
  let angle = (-Math.atan2(y, x) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle < -90) angle += 180; // never upside down
  return { length: Math.hypot(x, y), angle };
}

/**
 * @param {number[][][]} roads
 * @param {{ name: string | null, main: boolean }[]} streets  in the same order
 * @returns {{ name, position, angle, total }[]}  the longest road first
 */
export function streetLabels(roads, streets) {
  const labels = new Map();
  streets.forEach(({ name, main }, i) => {
    if (!main || !name) return;
    const label = labels.get(name) ?? { name, total: 0, best: 0 };
    labels.set(name, label);
    for (let k = 1; k < roads[i].length; k++) {
      const [start, end] = [roads[i][k - 1], roads[i][k]];
      const { length, angle } = measure([start, end]);
      label.total += length;
      if (length <= label.best) continue;
      Object.assign(label, { best: length, angle, position: [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2] });
    }
  });
  return [...labels.values()].map(({ best, ...label }) => label).sort((a, b) => b.total - a.total);
}
