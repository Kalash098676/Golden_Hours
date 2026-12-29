/** Round steps for an axis that includes zero and every value. */
export function axisTicks(lowest, highest, wanted = 5) {
  const raw = (highest - Math.min(0, lowest)) / wanted || 1;
  const size = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * size).find((value) => value >= raw);
  const first = Math.floor(Math.min(0, lowest) / step);
  const last = Math.ceil(highest / step);
  return Array.from({ length: last - first + 1 }, (_, i) => Math.round((first + i) * step * 1000) / 1000);
}

/** Returns a function: value -> position between two pixels. */
export const axisScale = (ticks, from, to) => (value) => from + ((value - ticks[0]) / (ticks.at(-1) - ticks[0])) * (to - from);
