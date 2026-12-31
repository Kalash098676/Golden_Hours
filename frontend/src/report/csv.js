import { SEVERITIES, STATUSES, TYPES } from '../labels.js';

const COLUMNS = [
  ['Saved at (UTC)', ({ createdAt }) => createdAt],
  ['Type', ({ type }) => TYPES[type] ?? type],
  ['Severity', ({ severity }) => SEVERITIES[severity]],
  ['Area', ({ area }) => area],
  ['Status', ({ status }) => STATUSES[status] ?? 'Interrupted'],
  ['Found by the driver', ({ foundByDriver }) => (foundByDriver ? 'yes' : 'no')],
  ['Finished by the simulator', ({ finishedBySimulator }) => (finishedBySimulator ? 'yes' : 'no')],
  ['Ambulance', ({ ambulance }) => ambulance],
  ['Hospital', ({ hospital }) => hospital],
  ['Dispatch time (s)', ({ dispatch }) => seconds(dispatch)],
  ['Travel time (s)', ({ travel }) => seconds(travel)],
  ['Response time (s)', ({ response }) => seconds(response)],
  ['Total time (s)', ({ total }) => seconds(total)],
  ['Data', () => 'simulated'],
];

const seconds = (value) => (value === null ? null : Math.round(value * 10) / 10);

/** A spreadsheet runs a text that starts like a formula, and hospitals choose their own names. */
function cell(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One line per trip. The first character tells Excel that it is UTF-8. */
export const tripsCsv = (trips) => `\uFEFF${[
  COLUMNS.map(([title]) => title), ...trips.map((trip) => COLUMNS.map(([, read]) => read(trip))),
].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
