// Words and layout of the report about saved trips, for the page and the PDF.

import { formatDuration, SEVERITIES, TYPES } from '../labels.js';
import { CONTENT_WIDTH, createPdf } from './pdf.js';

export const AREAS = { 'north-west': 'North-west', 'north-east': 'North-east', 'south-west': 'South-west', 'south-east': 'South-east' };
export const RANGES = { day: 'Last 24 hours', week: 'Last 7 days', month: 'Last 30 days', all: 'All time', custom: 'Choose dates' };
const DAYS = { day: 1, week: 7, month: 30 };
const DAY_MS = 86_400_000;

/** What to ask the server for. Null while the chosen dates are not complete or in the wrong order. */
export function reportQuery({ range, from, to, type, severity, area }, now = new Date()) {
  const query = { offset: String(now.getTimezoneOffset()) };
  if (range === 'custom') {
    const [start, end] = [new Date(`${from}T00:00:00`), new Date(`${to}T00:00:00`)]; // in the visitor's time zone
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return null;
    end.setDate(end.getDate() + 1); // the last day counts too
    Object.assign(query, { from: start.toISOString(), to: end.toISOString() });
  } else {
    query.to = now.toISOString();
    if (DAYS[range]) query.from = new Date(now.getTime() - DAYS[range] * DAY_MS).toISOString();
  }
  for (const [key, value] of Object.entries({ type, severity, area })) if (value) query[key] = value;
  return query;
}

export const describeFilters = ({ range, from, to, type, severity, area }) => [
  range === 'custom' ? `${from} to ${to}` : RANGES[range],
  type ? TYPES[type] : 'all types',
  severity ? SEVERITIES[severity].toLowerCase() : 'all severities',
  area ? AREAS[area].toLowerCase() : 'all areas',
].join(', ');

export const duration = (seconds) => (seconds == null ? 'Nothing yet' : formatDuration(seconds));
export const percent = (share) => (share == null ? 'Nothing yet' : `${(100 * share).toFixed(share < 0.1 ? 1 : 0)}%`);

/** "0:12 faster than in the period before", which is equally long. Null if there is nothing fair to compare. */
export function describeChange(now, before) {
  if (now == null || before == null) return null;
  const change = Math.round(now - before);
  return change === 0 ? 'the same as in the period before' : `${formatDuration(Math.abs(change))} ${change < 0 ? 'faster' : 'slower'} than in the period before`;
}

/** The main numbers: [name, value, explanation]. */
export const mainNumbers = ({ calls, completed, cancelled, interrupted, open, response, dispatch, travel, withinTarget, workload, before }) => [
  ['Average response', duration(response.average), describeChange(response.average, before?.response.average) ?? 'from the call to the patient'],
  ['Median response', duration(response.median), 'half of the patients were reached faster'],
  ['Slowest 10%', duration(response.p90), 'one patient in ten waited longer than this'],
  ['Within 4 minutes', percent(withinTarget), `of ${response.count} patients who were reached after a call`],
  ['Average dispatch', duration(dispatch.average), 'from the call until an ambulance is sent'],
  ['Average travel', duration(travel.average), 'from there to the patient'],
  ['Ambulances busy', percent(workload.share), 'share of their time on these trips'],
  ['Calls', calls.toLocaleString('en'), `${completed} completed, ${cancelled} cancelled, ${interrupted + open} not finished`],
];

export const formatKey = (key, by) => (by === 'hour'
  ? `${key.slice(8, 10)}/${key.slice(5, 7)} ${key.slice(11)}`
  : `${key.slice(8, 10)}/${key.slice(5, 7)}/${key.slice(0, 4)}`);

const BLUE = [0.13, 0.5, 0.68];
const ORANGE = [0.76, 0.4, 0.1];

/** The same numbers as on the page, as a PDF file. */
export function reportPdf(report, filters, now = new Date()) {
  const pdf = createPdf('GoldenHour response report');
  const heading = (text) => { pdf.keep(70); pdf.space(14); pdf.text(text, { size: 13, bold: true }); pdf.space(4); };
  pdf.text('GoldenHour response report', { size: 20, bold: true });
  pdf.text(`${describeFilters(filters)}. Made on ${now.toLocaleString('en-GB')}.`, { grey: 0.35 });
  pdf.text('All trips are simulated. They do not describe real ambulances, patients or time savings.', { bold: true });

  heading('Main numbers');
  pdf.table(['Number', 'Value', 'Meaning'], mainNumbers(report), [130, 90, CONTENT_WIDTH - 220]);

  const { trend } = report;
  const points = trend.points.filter(({ median }) => median !== null);
  if (points.length > 1) {
    heading(`Response time by ${trend.by}`);
    const height = 120;
    pdf.keep(height + 40);
    const largest = Math.max(...points.map(({ p90 }) => p90), 1);
    const [first, last] = [keyTime(points[0].key), keyTime(points.at(-1).key)];
    const x = (key) => ((keyTime(key) - first) / (last - first)) * (CONTENT_WIDTH - 20) + 10;
    const down = (value) => 22 + height - (value / largest) * height;
    [['Median', BLUE, 'median', 0], ['Slowest 10%', ORANGE, 'p90', 90]].forEach(([name, colour, field, left]) => {
      pdf.box(left, 4, 8, 8, colour);
      pdf.textAt(name, left + 12, 12, { size: 9 });
      pdf.line(points.map((point) => [x(point.key), down(point[field])]), colour, 1.5);
      points.forEach((point) => pdf.box(x(point.key) - 2, down(point[field]) - 2, 4, 4, colour));
    });
    for (const value of [0, largest / 2, largest]) {
      pdf.line([[0, down(value)], [CONTENT_WIDTH, down(value)]], [0.8, 0.8, 0.8], 0.5);
      pdf.textAt(formatDuration(value), CONTENT_WIDTH + 4, down(value) + 3, { size: 8, grey: 0.35 });
    }
    pdf.space(height + 26);
  }
  if (trend.points.length > 0) {
    if (points.length <= 1) heading(`Response time by ${trend.by}`);
    pdf.table([trend.by === 'hour' ? 'Hour' : 'Day', 'Calls', 'Median response', 'Slowest 10%'],
      trend.points.map(({ key, calls, median, p90 }) => [formatKey(key, trend.by), calls, duration(median), duration(p90)]), [130, 90, 140, 130]);
  }
  if (report.hotspots.length > 0) {
    heading('Places with the most calls');
    pdf.table(['Near', 'Calls', 'Average response'], report.hotspots.map(({ road, calls, response }) => [road, calls, duration(response.average)]), [260, 90, 140]);
  }
  heading('Ambulances');
  pdf.table(['Ambulance', 'Completed trips', 'Busy'], report.workload.perAmbulance.map(({ code, trips, share }) => [code, trips, percent(share)]), [200, 140, 140]);
  if (report.perHospital.length > 0) {
    heading('Hospitals');
    pdf.table(['Hospital', 'Completed trips'], report.perHospital.map(({ hospital, trips }) => [hospital, trips]), [320, 140]);
  }
  heading('How to read this');
  pdf.text('Times are simulated seconds. Patients whom a driver found are left out of the response times, because they waited for no ambulance. '
    + 'The busy share compares the time on completed trips with the time between the first and the last call of every run of the server.'
    + (report.limited ? ` Only the newest ${report.limited} trips are counted.` : ''));
  return pdf.bytes();
}

export const keyTime = (key) => Date.parse(key.length === 10 ? `${key}T00:00Z` : `${key}Z`);

/** Saves a file from the page. */
export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
