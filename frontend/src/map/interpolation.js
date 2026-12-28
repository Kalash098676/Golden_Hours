// The server sends about 5 positions per second, but screens draw about 60
// frames. We draw slightly in the past, so there is nearly always a known
// position on both sides of the moment being drawn. We slide between them.

export const RENDER_DELAY_MS = 250;
const KEEP_MS = 2000;

/** Adds a sample and drops old ones. Samples are { time, position }. */
export function addSample(samples, sample) {
  return [...samples.filter((old) => old.time > sample.time - KEEP_MS), sample];
}

/** Position at a moment in time, or null if there are no samples. */
export function positionAt(samples, time) {
  if (samples.length === 0) return null;
  if (time <= samples[0].time) return samples[0].position;
  for (let i = 1; i < samples.length; i++) {
    const before = samples[i - 1];
    const after = samples[i];
    if (time <= after.time) {
      const share = (time - before.time) / (after.time - before.time);
      return before.position.map((value, axis) => value + (after.position[axis] - value) * share);
    }
  }
  return samples.at(-1).position; // no newer data: wait here instead of guessing
}
