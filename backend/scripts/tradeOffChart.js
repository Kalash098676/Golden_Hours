// Draws time saved against delay to others as an SVG file for the README.
// The website draws the same data in TradeOffChart.jsx.

import { axisScale, axisTicks } from '../../frontend/src/components/charts/axis.js';

const WIDTH = 640;
const HEIGHT = 390;
const PLOT = { left: 50, right: 600, top: 106, bottom: 326 };
const TEXT = '#e8edf2';
const MUTED = '#9aa7b4';
const SERIES = [
  { key: 'waits', name: 'compared with waiting at red', color: '#38acd9' },
  { key: 'careful', name: 'compared with passing red carefully', color: '#c98500' },
];

export function drawTradeOff({ driving, patients }) {
  const lines = SERIES.map((series) => ({
    ...series,
    points: driving[series.key].leads.map(({ leadSeconds, saved, extraDelay }) => ({ leadSeconds, delay: extraDelay.mean, saved: saved.mean })),
  }));
  const all = lines.flatMap(({ points }) => points);
  const range = (key) => axisTicks(Math.min(...all.map((point) => point[key])), Math.max(...all.map((point) => point[key])));
  const [xTicks, yTicks] = [range('delay'), range('saved')];
  const x = axisScale(xTicks, PLOT.left, PLOT.right);
  const y = axisScale(yTicks, PLOT.bottom, PLOT.top);
  const label = (at, top, text, more = '') => `<text x="${at}" y="${top}" font-size="12" fill="${MUTED}" ${more}>${text}</text>`;
  const title = 'Ambulance time saved against waiting of other drivers';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${title}" font-family="Segoe UI, Arial, sans-serif">
  <rect width="100%" height="100%" rx="8" fill="#11151b"/>
  <text x="20" y="30" font-size="16" font-weight="600" fill="${TEXT}">${title}</text>
  <text x="20" y="50" font-size="12.5" fill="${MUTED}">Each point is one lead time, averaged over ${patients} trips. Simulated data only.</text>
  ${lines.map(({ name, color }, i) => `<circle cx="${26 + i * 220}" cy="70" r="5" fill="${color}"/>${label(38 + i * 220, 74, `Saved ${name}`)}`).join('\n  ')}
  ${label(20, 96, 'Seconds saved')}
  ${yTicks.map((tick) => `<line x1="${PLOT.left}" x2="${PLOT.right}" y1="${y(tick)}" y2="${y(tick)}" stroke="#29313b"/>${label(PLOT.left - 8, y(tick) + 4, tick, 'text-anchor="end"')}`).join('\n  ')}
  ${xTicks.map((tick) => label(x(tick), PLOT.bottom + 20, tick, 'text-anchor="middle"')).join('\n  ')}
  ${lines.map(({ color, points }) => `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points.map((point) => `${x(point.delay)},${y(point.saved)}`).join(' ')}"/>
  ${points.map((point, i) => `<circle cx="${x(point.delay)}" cy="${y(point.saved)}" r="5" fill="${color}" stroke="#11151b" stroke-width="2"/>${label(x(point.delay), y(point.saved) + (i === 0 ? 20 : -11), `${point.leadSeconds} s`, 'text-anchor="middle"')}`).join('\n  ')}`).join('\n  ')}
  ${label((PLOT.left + PLOT.right) / 2, HEIGHT - 18, 'Extra waiting of all other drivers together, vehicle-seconds per trip', 'text-anchor="middle"')}
</svg>
`;
}
