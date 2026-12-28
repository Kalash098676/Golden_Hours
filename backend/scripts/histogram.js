// Draws the experiment's chart as an SVG file for the README.

import { SAME_SECONDS } from '../src/core/experiment.js';

const BIN = 15; // seconds
const COLUMN = 44;
const LEFT = 46;
const TOP = 74;
const PLOT = 190;
const STYLE = 'font-family="Segoe UI, Arial, sans-serif"';
const TEXT = '#e8edf2';
const MUTED = '#9aa7b4';

/** Counts races per group: slower, no difference, then steps of 15 seconds. */
export function binSavings(races) {
  const saved = races.map(({ savedSeconds }) => savedSeconds);
  const slower = saved.filter((value) => value <= -SAME_SECONDS).length;
  const bins = [{ label: 'None', count: saved.filter((value) => Math.abs(value) < SAME_SECONDS).length }];
  if (slower > 0) bins.unshift({ label: 'Slower', count: slower });
  for (let from = 0; from <= Math.max(...saved); from += BIN) {
    const count = saved.filter((value) => value >= Math.max(from, SAME_SECONDS) && value < from + BIN).length;
    bins.push({ label: `${Math.max(from, SAME_SECONDS)}–${from + BIN - 1}`, count });
  }
  return bins;
}

export function drawHistogram(races, summary) {
  const bins = binSavings(races);
  const largest = Math.max(...bins.map(({ count }) => count));
  const width = Math.max(560, LEFT + bins.length * COLUMN + 20);
  const base = TOP + PLOT;
  const columns = bins.map(({ label, count }, i) => {
    const x = LEFT + i * COLUMN;
    const height = (count / largest) * PLOT;
    const r = Math.min(4, height);
    const middle = x + COLUMN / 2;
    const bar = `<path fill="#38acd9" d="M${x + 10},${base} v${-(height - r)} a${r},${r} 0 0 1 ${r},${-r} h${COLUMN - 20 - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${height - r} z"/>`;
    return `${count > 0 ? bar : ''}
  <text x="${middle}" y="${base - height - 7}" text-anchor="middle" font-size="12" fill="${TEXT}">${count}</text>
  <text x="${middle}" y="${base + 17}" text-anchor="middle" font-size="10.5" fill="${MUTED}">${label}</text>`;
  });
  const title = `Time saved by the green corridor in ${summary.races} simulated races`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${base + 48}" width="${width}" height="${base + 48}" role="img" aria-label="${title}. Average ${summary.meanSavedSeconds} seconds." ${STYLE}>
  <rect width="100%" height="100%" rx="8" fill="#11151b"/>
  <text x="20" y="30" font-size="16" font-weight="600" fill="${TEXT}">${title}</text>
  <text x="20" y="50" font-size="12.5" fill="${MUTED}">Number of races. Average saving: ${summary.meanSavedSeconds} s. Simulated data only.</text>
  ${columns.join('\n  ')}
  <line x1="20" x2="${width - 20}" y1="${base}" y2="${base}" stroke="#29313b"/>
  <text x="${width / 2}" y="${base + 38}" text-anchor="middle" font-size="12" fill="${MUTED}">Seconds saved</text>
</svg>
`;
}
