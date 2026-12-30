import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEmergency, createWorld, tick } from '../src/core/engine.js';
import { createAreas, durationsOf, tripReport, tripRows } from '../src/core/tripReport.js';
import { parseFilters } from '../src/http/routes/analytics.js';
import { squareGraph } from './helpers.js';

const graph = squareGraph();
const fleet = [{ id: 'x', code: 'AMB-1' }, { id: 'y', code: 'AMB-2' }];
const at = (id) => { const { lat, lon } = graph.nodes.get(id); return [lat, lon]; };

/** A finished trip: called at `start`, sent after 10 s, there after `response` s, at the hospital 200 s later. */
const trip = ({ start = 0, response = 100, nodeId = 'a', day = '2026-12-01', ...rest } = {}) => ({
  type: 'other', severity: 2, status: 'COMPLETED', nodeId, position: at(nodeId), ambulanceId: 'x', hospitalName: 'H', runId: 'r1', foundByDriver: false,
  times: { created: start, assigned: start + 10, atPatient: start + response, leftScene: start + response + 50, atHospital: start + response + 200 },
  createdAt: new Date(`${day}T12:00:00Z`), ...rest,
});
const report = (trips, options = {}) => tripReport(graph, { trips, before: null, fleet, filter: {}, from: null, to: new Date('2026-12-31'), ...options });

test('response, dispatch and travel times are right, also the median and the slowest tenth', () => {
  const result = report([100, 200, 300, 400, 500].map((response) => trip({ response })));
  assert.deepEqual([result.response.average, result.response.median, result.response.p90], [300, 300, 460]);
  assert.equal(result.dispatch.average, 10);
  assert.equal(result.travel.average, 290);
  assert.equal(result.total.average, 500);
  assert.equal(result.withinTarget, 0.4); // 100 and 200 of the five are within 240 s
});

test('found patients, cancelled calls and unfinished trips do not change the response time', () => {
  const never = { assigned: null, atPatient: null, leftScene: null, atHospital: null };
  const result = report([
    trip({ response: 100 }), trip({ response: 1, foundByDriver: true }),
    trip({ status: 'CANCELLED', ambulanceId: null, times: { created: 5, ...never } }), trip({ status: 'INTERRUPTED', times: { created: 5, ...never, assigned: 6 } }),
  ]);
  assert.deepEqual([result.calls, result.completed, result.cancelled, result.interrupted, result.response.count, result.response.average], [4, 2, 1, 1, 1, 100]);
});

test('without trips every number is empty, not zero or wrong', () => {
  const result = report([]);
  assert.deepEqual([result.calls, result.response.average, result.withinTarget, result.workload.share], [0, null, null, null]);
  assert.deepEqual([result.hotspots, result.trend.points, result.perHospital], [[], [], []]);
});

test('workload is the busy share of the time that the runs lasted', () => {
  // Run 1 lasts 0 to 1000, run 2 lasts 0 to 1000. AMB-1 is busy for 290 s in each.
  const last = { status: 'CANCELLED', ambulanceId: null, times: { created: 1000, assigned: null, atPatient: null, leftScene: null, atHospital: null } };
  const trips = ['r1', 'r2'].flatMap((runId) => [trip({ runId }), trip({ ...last, runId, type: 'stroke' })]);
  const { workload } = report(trips);
  assert.equal(workload.observedSeconds, 2000);
  assert.deepEqual(workload.perAmbulance.map(({ code, trips: count, share }) => [code, count, share]), [['AMB-1', 2, 0.29], ['AMB-2', 0, 0]]);
  assert.equal(workload.share, 0.145);
  assert.equal(report(trips, { filter: { type: 'other' } }).workload.observedSeconds, 2000, 'a filter does not shorten the time');
});

test('filters choose by type, severity and area, and the four areas cover the map', () => {
  const areaOf = createAreas(graph);
  const trips = [...graph.nodes.keys()].map((nodeId, i) => trip({ nodeId, type: i === 0 ? 'stroke' : 'other', severity: i === 1 ? 1 : 3 }));
  assert.equal(report(trips, { filter: { type: 'stroke' } }).calls, 1);
  assert.equal(report(trips, { filter: { severity: 1 } }).calls, 1);
  const areas = ['north-west', 'north-east', 'south-west', 'south-east'].map((area) => report(trips, { filter: { area } }).calls);
  assert.equal(areas.reduce((sum, count) => sum + count, 0), trips.length);
  assert.ok(areas.every((count, i) => count === trips.filter(({ position }) => areaOf(position) === ['north-west', 'north-east', 'south-west', 'south-east'][i]).length));
});

test('the trend uses the days of the visitor, and hours for a short time', () => {
  const late = trip({ createdAt: new Date('2026-12-01T20:00:00Z') }); // already 2 December in India
  assert.deepEqual(report([late]).trend.points.map(({ key }) => key), ['2026-12-01']);
  assert.deepEqual(report([late], { offsetMinutes: -330 }).trend.points.map(({ key }) => key), ['2026-12-02']);
  const short = report([late], { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-02T00:00:00Z') });
  assert.deepEqual([short.trend.by, short.trend.points[0].key], ['hour', '2026-12-01T20:00']);
});

test('places with several calls are hotspots, a single call is not', () => {
  const { hotspots } = report([trip(), trip(), trip(), trip({ nodeId: 'c' })]);
  assert.equal(hotspots[0].calls >= 3, true);
  assert.ok(hotspots.every(({ calls }) => calls >= 2));
});

test('the comparison uses the same filter', () => {
  const { before } = report([trip()], { before: [trip({ response: 50 }), trip({ response: 999, type: 'stroke' })], filter: { type: 'other' } });
  assert.deepEqual([before.calls, before.response.average], [1, 50]);
});

test('a row for the download has no exact place and no driver', () => {
  const [row] = tripRows(graph, { trips: [trip()], fleet, filter: {} });
  assert.equal(row.ambulance, 'AMB-1');
  assert.ok(!('position' in row) && !('nodeId' in row) && !('severityLog' in row));
});

test('a trip of the real engine gives the same times', () => {
  let world = createWorld(graph, {
    ambulances: [{ id: 'x', code: 'AMB-1', nodeId: 'a' }],
    hospitals: [{ id: 'h', name: 'H', nodeId: 'd', specialties: ['general'], totalBeds: 1, freeBeds: 1 }],
  });
  world = createEmergency(graph, world, { id: 'e', type: 'other', severity: 1, nodeId: 'c' }).world;
  let last;
  for (let i = 0; i < 20_000 && world.emergencies.length > 0; i++) {
    const next = tick(graph, world);
    last = next.events.findLast(({ type }) => type === 'EMERGENCY_UPDATED')?.emergency ?? last;
    world = next.world;
  }
  const { dispatch, travel, response, total, busy } = durationsOf(last);
  assert.equal(last.status, 'COMPLETED');
  assert.ok(Math.abs(dispatch + travel - response) < 1e-6 && response > 0 && total > response && busy <= total);
});

test('wrong filters are refused', () => {
  const day = '2026-12-01T00:00:00Z';
  assert.deepEqual(parseFilters({}).filter, { type: undefined, severity: undefined, area: undefined });
  assert.equal(parseFilters({ severity: '1', from: day }).filter.severity, 1);
  for (const query of [
    { type: 'x' }, { type: ['other'] }, { severity: '4' }, { area: 'moon' }, { from: 'yesterday' }, { from: { $gt: '' } }, { from: day, to: day }, { offset: '9999' }, { other: '1' },
  ]) assert.throws(() => parseFilters(query), { status: 400 }, JSON.stringify(query));
});
