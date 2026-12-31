import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tripsCsv } from '../src/report/csv.js';
import { createPdf, wrap } from '../src/report/pdf.js';
import { describeChange, reportPdf, reportQuery } from '../src/report/tripReport.js';

const text = (bytes) => String.fromCharCode(...bytes);
const row = {
  createdAt: '2026-12-01T10:00:00.000Z', type: 'cardiac', severity: 1, area: 'north-east', status: 'COMPLETED', foundByDriver: false,
  ambulance: 'AMB-1', hospital: 'City, "Main"', dispatch: 0.1, travel: 99.94, response: 100.04, total: 500,
};

test('the CSV has one line per trip, and says that the data is simulated', () => {
  const lines = tripsCsv([row, { ...row, response: null }]).trimEnd().split('\r\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\uFEFFSaved at/);
  assert.equal(lines[1], '2026-12-01T10:00:00.000Z,Cardiac,Critical,north-east,Completed,no,no,AMB-1,"City, ""Main""",0.1,99.9,100,500,simulated');
  assert.match(lines[2], /,99.9,,500,/);
});

test('a hospital name can never be a formula in a spreadsheet', () => {
  for (const hospital of ['=1+1', '+1', '-1', '@SUM(A1)']) assert.ok(tripsCsv([{ ...row, hospital }]).includes(`,'${hospital},`));
});

test('every object of the PDF is where its table of contents says', () => {
  const pdf = createPdf('Title (1)');
  pdf.text('Hello (world) \\ é ಕ');
  pdf.table(['A', 'B'], Array.from({ length: 120 }, (_, i) => [i, 'x '.repeat(60)]), [60, 200]);
  const file = text(pdf.bytes());
  assert.ok(file.includes('(Hello \\(world\\) \\\\ é ?)'));
  assert.ok(Number(file.match(/\/Count (\d+)/)[1]) > 3);
  const start = Number(file.match(/startxref\n(\d+)/)[1]);
  assert.equal(file.slice(start, start + 4), 'xref');
  const offsets = [...file.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map(([, offset]) => Number(offset));
  offsets.forEach((offset, i) => assert.ok(file.startsWith(`${i + 1} 0 obj`, offset)));
  for (const [, length, content] of file.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) assert.equal(content.length, Number(length));
});

test('long text is broken between words', () => {
  assert.ok(wrap('one two three four', 40, 10).every((line) => line.length <= 8));
  assert.equal(wrap('one two three four', 40, 10).join(' '), 'one two three four');
});

const summary = (value) => ({ count: value === null ? 0 : 3, average: value, median: value, p90: value });
test('the report can be made with and without numbers', () => {
  const report = {
    calls: 3, completed: 3, cancelled: 0, interrupted: 0, open: 0, response: summary(100), dispatch: summary(1), travel: summary(99), withinTarget: 1, before: null,
    workload: { share: 0.1, perAmbulance: [{ id: 'x', code: 'AMB-1', trips: 3, share: 0.1 }] }, hotspots: [], perHospital: [], limited: null,
    trend: { by: 'day', points: [{ key: '2026-12-01', calls: 2, median: 90, p90: 100 }, { key: '2026-12-03', calls: 1, median: null, p90: null }] },
  };
  const filters = { range: 'month', type: '', severity: '', area: '' };
  assert.ok(text(reportPdf(report, filters)).includes('All trips are simulated'));
  const empty = { ...report, response: summary(null), dispatch: summary(null), travel: summary(null), withinTarget: null, trend: { by: 'day', points: [] } };
  assert.ok(!/NaN|undefined|null/.test(text(reportPdf(empty, filters))));
});

test('the question to the server covers whole days, and waits for complete dates', () => {
  const chosen = { range: 'custom', from: '2026-12-01', to: '2026-12-02', type: 'stroke', severity: '', area: '' };
  const { from, to, type, ...rest } = reportQuery(chosen);
  assert.equal(new Date(to) - new Date(from), 2 * 86_400_000);
  assert.equal(type, 'stroke');
  assert.deepEqual(Object.keys(rest), ['offset']);
  assert.equal(reportQuery({ ...chosen, to: '' }), null);
  assert.equal(reportQuery({ ...chosen, to: '2026-11-01' }), null);
  assert.ok(!('from' in reportQuery({ range: 'all' })));
});

test('a worse time is called slower', () => {
  assert.match(describeChange(120, 100), /^0:20 slower/);
  assert.match(describeChange(100, 160), /^1:00 faster/);
  assert.equal(describeChange(100, null), null);
});
