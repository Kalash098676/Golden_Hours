// Shapes the messages sent to browsers. They contain only what the UI needs.

import { bedView } from '../core/beds.js';
import { canDispatch, isLost } from '../core/duty.js';
import { metersRemaining, secondsRemaining } from '../core/movement.js';
import { pathGeometry } from '../core/routing/graph.js';
import { junctionsAhead } from '../core/signals/corridor.js';
import { priorityFor } from '../core/signals/policy.js';
import { secondsOfDay, travelTimesNow } from '../core/traffic/travelTimes.js';

/** What the signals do for an ambulance with a patient, and if a light helps it or makes it wait right now. */
function signalHelp(world, ambulance) {
  const { id, emergencyId } = ambulance;
  const emergency = emergencyId && world.emergencies.find((item) => item.id === emergencyId);
  // Our signals are simulated, so real crews hear nothing about them.
  if (!emergency || world.realTime) return { priority: null, signalNow: null };
  if (isLost(ambulance)) return { priority: 'LOST', signalNow: null };
  let signalNow = null;
  if (world.signals.some(({ corridorFor }) => corridorFor === id)) signalNow = 'HELPS';
  else if (world.signals.some(({ conflictKey }) => conflictKey?.endsWith(`>${id}`))) signalNow = 'OTHER_FIRST';
  return { priority: priorityFor(emergency.severity, world.corridor) ?? 'OFF', signalNow };
}

/** Is a reported traffic jam on the part of the route that still lies ahead? */
function jamAhead({ congestion }, { route }) {
  if (!route || congestion.length === 0) return false;
  const jammed = new Set(congestion.flatMap(({ edgeIds }) => edgeIds));
  return route.edgeIds.slice(route.edgeIndex).some((id) => jammed.has(id));
}

const SIGNAL_NEAR_SECONDS = 60;

/** [junction id, seconds] of the next signal on a trip with a patient, or null. */
function nextSignal(graph, world, ambulance, cost) {
  if (world.realTime || !ambulance.route || !ambulance.emergencyId || isLost(ambulance)) return null;
  const [next] = junctionsAhead(graph, ambulance.route, SIGNAL_NEAR_SECONDS, cost);
  return next ? [next.junctionId, Math.ceil(next.etaSeconds)] : null;
}

const round = (value, digits) => Number(value.toFixed(digits));

/** How good and how old the place of a real vehicle is. The age is counted here, because the clock of a browser can be wrong. */
function gpsView({ mode, gps }, now) {
  if (mode !== 'GPS' || !gps?.heardAt) return null;
  const { accuracy, heardAt, speedKmh, heading, source } = gps;
  return { ...(source && { source }), accuracy: Math.round(accuracy), ageSeconds: Math.max(0, Math.round((now - heardAt) / 1000)), speedKmh: speedKmh === null ? null : Math.round(speedKmh), heading: heading === null ? null : Math.round(heading) };
}

/** Small and frequent: about 5 per second. */
export function stateMessage(graph, world, settings, now = Date.now()) {
  const cost = travelTimesNow(graph, world);
  return {
    type: 'state',
    payload: {
      tick: world.tick,
      simTime: round(world.simTime, 1),
      clockSeconds: Math.floor(secondsOfDay(world)),
      ...settings,
      ambulances: world.ambulances.map((ambulance) => ({
        id: ambulance.id,
        status: ambulance.status,
        emergencyId: ambulance.emergencyId,
        position: ambulance.position.map((value) => round(value, 6)), // about 10 cm
        speedKmh: ambulance.speedKmh,
        atRed: ambulance.atRed,
        jamAhead: jamAhead(world, ambulance),
        nextSignal: nextSignal(graph, world, ambulance, cost),
        ...signalHelp(world, ambulance),
        duty: ambulance.duty,
        location: isLost(ambulance) ? 'LOST' : ambulance.mode, // DEMO, GPS, LOST or null
        ...(ambulance.mode === 'GPS' && { gps: gpsView(ambulance, now) }),
        offMap: ambulance.mode === 'GPS' && ambulance.offMap === true,
        // Driving to a patient or a hospital where our map has no road
        noRoute: ambulance.emergencyId !== null && !ambulance.route && ambulance.status !== 'ON_SCENE',
        free: canDispatch(ambulance),
        etaSeconds: ambulance.route && Math.ceil(secondsRemaining(graph, ambulance.route, cost)),
        metersLeft: ambulance.route && Math.round(metersRemaining(graph, ambulance.route)),
        routeMeters: ambulance.route && Math.round(metersRemaining(graph, { ...ambulance.route, edgeIndex: 0, offset: 0 })),
      })),
      // Short on purpose, as this is sent 5 times a second:
      // [junction id, green or changing phase, state, ambulance being helped]
      signals: world.realTime ? [] : world.signals.map((s) => [s.junctionId, s.phase, s.state, s.corridorFor]),
    },
  };
}

/** Large and rare: everything a new client needs, sent once after connecting. */
export function snapshotMessage(graph, world, settings) {
  const { payload } = stateMessage(graph, world, settings);
  return {
    type: 'snapshot',
    payload: {
      ...payload,
      ambulances: payload.ambulances.map((ambulance, i) => ({
        ...ambulance,
        code: world.ambulances[i].code,
        ...(world.realTime && { level: world.ambulances[i].level ?? null }),
        route: routeShape(graph, world.ambulances[i]),
      })),
      hospitals: world.hospitals.map((hospital) => ({ id: hospital.id, name: hospital.name, ...bedView(world, hospital) })),
      emergencies: world.emergencies.map(publicEmergency),
      congestion: world.congestion.map(publicCongestion),
    },
  };
}

/** Turns an engine event into a message. The world is needed only with real ambulances, for the age of bed numbers. Sent only when something changes. */
export function eventMessage(graph, event, world = {}) {
  switch (event.type) {
    case 'EMERGENCY_UPDATED':
      return { type: 'emergency.updated', payload: publicEmergency(event.emergency) };
    case 'ROUTE_UPDATED':
      return {
        type: 'route.updated',
        payload: { ambulanceId: event.ambulance.id, route: routeShape(graph, event.ambulance) },
      };
    case 'HOSPITAL_UPDATED':
      return {
        type: 'hospital.updated',
        payload: { id: event.hospital.id, ...bedView(world, event.hospital) },
      };
    case 'TRAFFIC_UPDATED':
      return { type: 'traffic.updated', payload: { congestion: event.congestion.map(publicCongestion) } };
    case 'SIGNAL_DECISION':
      return { type: 'signal.decision', payload: event.decision };
    default:
      throw new Error(`No message for event ${event.type}`);
  }
}

const routeShape = (graph, { route }) => (route ? pathGeometry(graph, route.edgeIds) : null);

// The browser gets route shapes separately, so it does not need the road ids.
const publicEmergency = ({ routes, ...rest }) => rest;
export const publicCongestion = ({ edgeIds, ...rest }) => ({ ...rest, roadCount: edgeIds.length });

/** Both sides of a running race, for the two maps. */
export function raceStateMessage(graph, { id, info, race }) {
  const side = (name) => {
    const world = race.worlds[name];
    const emergency = world.emergencies[0]; // gone once the trip is complete
    const ambulance = world.ambulances.find((item) => item.id === (emergency?.ambulanceId ?? race.results[name]?.ambulanceId));
    const { payload } = stateMessage(graph, world, {});
    return {
      simTime: payload.simTime,
      signals: payload.signals,
      emergency: emergency ? publicEmergency(emergency) : null,
      ambulance: ambulance
        ? { ...payload.ambulances.find((item) => item.id === ambulance.id), code: ambulance.code, route: routeShape(graph, ambulance) }
        : null,
      result: publicResult(race.results[name]),
    };
  };
  return { type: 'race.state', payload: { raceId: id, seed: info.seed, normal: side('normal'), corridor: side('corridor') } };
}

export const publicResult = (result) => {
  if (!result) return null;
  const { edgeIds, ...rest } = result;
  return rest;
};
