// The numbers of the analytics page, from saved trips. Pure: it gets the trips
// and returns the report, so every number can be tested without a database.

import { average, quantile } from './experiment.js';

export const TARGET_SECONDS = 240; // the same target as in the experiments
export const AREAS = ['north-west', 'north-east', 'south-west', 'south-east'];
const HOTSPOT_METERS = 400;
const MOST_HOTSPOTS = 5;
const METERS_PER_DEGREE = 111_320; // of latitude
const HOUR_MS = 3_600_000;

/** Returns a function: position -> one of AREAS, seen from the middle of the map. */
export function createAreas(graph) {
  const nodes = [...graph.nodes.values()];
  const middle = (key) => (Math.min(...nodes.map((node) => node[key])) + Math.max(...nodes.map((node) => node[key]))) / 2;
  const [lat, lon] = [middle('lat'), middle('lon')];
  return ([north, east]) => `${north >= lat ? 'north' : 'south'}-${east >= lon ? 'east' : 'west'}`;
}

const between = (from, to) => (from == null || to == null ? null : to - from);

/** The durations of one trip in seconds: simulated ones, or real ones if the trip has `realTime`. Null where there is nothing to measure. */
export function durationsOf({ times, foundByDriver, finishedBySimulator, timesEstimated }) {
  // The phone of a real trip failed, and the simulator made up the rest. That is no measurement.
  // Neither is a trip whose times had to be guessed, see toRealTime() in restore.js.
  if (finishedBySimulator || timesEstimated) return { dispatch: null, travel: null, response: null, total: null, busy: null };
  // A patient whom a driver finds waited for nobody, so these trips would make the averages look too good.
  const since = (from, to) => (foundByDriver ? null : between(from, to));
  return {
    dispatch: since(times.created, times.assigned),
    travel: since(times.assigned, times.atPatient),
    response: since(times.created, times.atPatient),
    total: since(times.created, times.atHospital),
    busy: between(times.assigned, times.atHospital),
  };
}

function summarise(values) {
  const sorted = values.filter((value) => value !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return { count: 0, average: null, median: null, p90: null };
  return { count: sorted.length, average: average(sorted), median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9) };
}

export const matches = (areaOf, { type, severity, area }) => (trip) => (
  (!type || trip.type === type) && (!severity || trip.severity === severity) && (!area || areaOf(trip.position) === area)
);

/** What one group of trips has in common. */
function measure(trips) {
  const all = trips.map(durationsOf);
  const of = (key) => summarise(all.map((durations) => durations[key]));
  const response = of('response');
  const count = (...statuses) => trips.filter(({ status }) => statuses.includes(status)).length;
  return {
    calls: trips.length,
    completed: count('COMPLETED'),
    cancelled: count('CANCELLED'),
    interrupted: count('INTERRUPTED'),
    open: count('WAITING', 'TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'),
    response,
    dispatch: of('dispatch'),
    travel: of('travel'),
    total: of('total'),
    withinTarget: response.count === 0 ? null : all.filter((item) => item.response !== null && item.response <= TARGET_SECONDS).length / response.count,
  };
}

/** The simulated time between the first and the last sign of life of every run of the server. */
function observedSeconds(trips) {
  const runs = new Map();
  for (const { runId, times } of trips) {
    const seen = Object.values(times).filter((time) => time !== null);
    const run = runs.get(runId) ?? { from: Infinity, to: -Infinity };
    runs.set(runId, { from: Math.min(run.from, ...seen), to: Math.max(run.to, ...seen) });
  }
  return [...runs.values()].reduce((sum, { from, to }) => sum + to - from, 0);
}

function workload(trips, observed, fleet) {
  const rows = new Map(fleet.map(({ id, code }) => [id, { id, code, trips: 0, busySeconds: 0 }]));
  for (const trip of trips) {
    const { busy } = durationsOf(trip);
    if (busy === null || !trip.ambulanceId) continue;
    const row = rows.get(trip.ambulanceId) ?? { id: trip.ambulanceId, code: 'No longer in the fleet', trips: 0, busySeconds: 0 };
    rows.set(row.id, { ...row, trips: row.trips + 1, busySeconds: row.busySeconds + busy });
  }
  const perAmbulance = [...rows.values()].map((row) => ({ ...row, share: observed > 0 ? row.busySeconds / observed : null }));
  return {
    share: observed > 0 && perAmbulance.length > 0 ? average(perAmbulance.map(({ share }) => share)) : null,
    observedSeconds: observed,
    perAmbulance: perAmbulance.toSorted((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })),
  };
}

/** The places with the most calls. Each call belongs to the first busy place close to it. */
function hotspots(graph, trips) {
  // Metres on a flat map are exact enough for a few hundred metres, and quick to compare.
  const places = new Map();
  for (const trip of trips) {
    if (!trip.nodeId) continue; // its exact place was deleted, see patientData.js
    const [lat, lon] = trip.position;
    const place = places.get(trip.nodeId) ?? {
      nodeId: trip.nodeId, position: trip.position, north: lat * METERS_PER_DEGREE, east: lon * METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180), trips: [],
    };
    place.trips.push(trip);
    places.set(trip.nodeId, place);
  }
  const isNear = (a, b) => (a.north - b.north) ** 2 + (a.east - b.east) ** 2 <= (HOTSPOT_METERS / 2) ** 2;
  const found = [];
  while (found.length < MOST_HOTSPOTS) {
    const left = [...places.values()];
    let best = null;
    for (const centre of left) {
      let calls = 0;
      for (const other of left) if (isNear(centre, other)) calls += other.trips.length;
      if (!best || calls > best.calls) best = { centre, calls };
    }
    if (!best || best.calls < 2) break; // a single call is no hotspot
    const members = left.filter((place) => isNear(best.centre, place));
    members.forEach(({ nodeId }) => places.delete(nodeId));
    found.push({
      road: roadAt(graph, best.centre.nodeId), position: best.centre.position, calls: best.calls,
      response: measure(members.flatMap((place) => place.trips)).response,
    });
  }
  return found;
}

function roadAt(graph, nodeId) {
  return graph.outgoing.get(nodeId)?.find(({ name }) => name)?.name ?? 'A road without a name';
}

/** One entry per day, or per hour for a short time, in the visitor's own time zone. */
function trend(trips, { hourly, offsetMinutes }) {
  const groups = new Map();
  for (const trip of trips) {
    const local = new Date(trip.createdAt.getTime() - offsetMinutes * 60_000).toISOString();
    const key = hourly ? `${local.slice(0, 13)}:00` : local.slice(0, 10);
    groups.set(key, [...(groups.get(key) ?? []), trip]);
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, members]) => {
    const { response, calls } = measure(members);
    return { key, calls, median: response.median, p90: response.p90, measured: response.count };
  });
}

/**
 * @param {object[]} options.trips     all saved trips of the chosen time
 * @param {object[]|null} options.before  those of the time just before, equally long
 * @param {{ id: string, code: string }[]} options.fleet  the ambulances now, so that idle ones count too
 * @param {{ type?: string, severity?: number, area?: string }} options.filter
 */
export function tripReport(graph, { trips, before, fleet, filter, from, to, offsetMinutes = 0 }) {
  const isWanted = matches(createAreas(graph), filter);
  const chosen = trips.filter(isWanted);
  const perHospital = new Map();
  for (const { status, hospitalName } of chosen) {
    if (status !== 'COMPLETED') continue;
    perHospital.set(hospitalName ?? 'Unknown', (perHospital.get(hospitalName ?? 'Unknown') ?? 0) + 1);
  }
  const hourly = from !== null && to - from <= 48 * HOUR_MS;
  return {
    ...measure(chosen),
    before: before && measure(before.filter(isWanted)),
    // The whole time counts, not only the time of the chosen kind of trips.
    workload: workload(chosen, observedSeconds(trips), fleet),
    hotspots: hotspots(graph, chosen),
    trend: { by: hourly ? 'hour' : 'day', points: trend(chosen, { hourly, offsetMinutes }) },
    perHospital: [...perHospital].map(([hospital, count]) => ({ hospital, trips: count })).sort((a, b) => b.trips - a.trips || a.hospital.localeCompare(b.hospital)),
  };
}

/** One line per trip for a download. Without the exact place of the patient. */
export function tripRows(graph, { trips, fleet, filter }) {
  const areaOf = createAreas(graph);
  const codes = new Map(fleet.map(({ id, code }) => [id, code]));
  return trips.filter(matches(areaOf, filter)).map((trip) => {
    const { busy, ...durations } = durationsOf(trip);
    return {
      createdAt: trip.createdAt.toISOString(), type: trip.type, severity: trip.severity, area: areaOf(trip.position), status: trip.status,
      foundByDriver: trip.foundByDriver === true, finishedBySimulator: trip.finishedBySimulator === true, ambulance: codes.get(trip.ambulanceId) ?? null, hospital: trip.hospitalName, ...durations,
    };
  });
}
