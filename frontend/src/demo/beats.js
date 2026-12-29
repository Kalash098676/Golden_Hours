// Turns what the engine did into the story's captions. Each one says what
// happened and why. The numbers come from the engine's own events.

import { FIRST, SECOND } from '../../../backend/src/core/story.js';
import { formatDuration, SEVERITIES } from '../labels.js';

const lower = (severity) => SEVERITIES[severity].toLowerCase();

/** Every moment the story can explain, in the order it usually happens. */
export const BEAT_KEYS = [
  'call', 'dispatch', 'signal', 'jam', 'reroute', 'second-call', 'on-scene', 'to-hospital', 'conflict', 'arrival',
];

/** The moments of the replay, in order. */
export const REPLAY_KEYS = ['replay-call', 'replay-dispatch', 'replay-patient', 'replay-arrival'];

/**
 * The same call again, with the ambulances at the planned spots.
 * @param {object} firstRun  the critical patient's trip in the first run, to compare with
 */
export function findReplayBeats({ after, events, seen, firstRun }) {
  const beats = [];
  const add = (key, title, why, points) => {
    if (seen.has(key)) return;
    seen.add(key);
    beats.push({ key, title, why, points });
  };
  for (const { emergency } of events) {
    if (emergency?.id !== FIRST) continue;
    const { status, position, times, routes, ambulanceId } = emergency;
    const ambulance = after.ambulances.find(({ id }) => id === ambulanceId);
    if (status === 'WAITING') {
      add('replay-call', 'The same call, from better waiting spots',
        'Only the six waiting spots are different now. The patient, the jam and the second call stay the same, and lights still turn green.',
        after.ambulances.map((each) => each.position));
    } else if (status === 'TO_PATIENT') {
      add('replay-dispatch', `This time ${ambulance.code} is sent`,
        `Of all free ambulances, it now has the shortest drive: ${formatDuration(routes[0].seconds)}.`, [ambulance.position, position]);
    } else if (status === 'ON_SCENE') {
      add('replay-patient', `${ambulance.code} has reached the patient`,
        `It took ${formatDuration(times.atPatient - times.created)}. In the first run it took ${formatDuration(firstRun.responseSeconds)}.`, [position]);
    } else if (status === 'COMPLETED') {
      add('replay-arrival', 'At the hospital again',
        `${formatDuration(times.atHospital - times.created)} after the call. In the first run it took ${formatDuration(firstRun.totalSeconds)}.`, [ambulance.position]);
    }
  }
  return beats;
}

/**
 * Finds the new moments in one tick.
 * @param {Set<string>} seen  keys that were already explained; new ones are added
 * @returns {{ key, title, why, points }[]}  points: places the map should show
 */
export function findBeats({ graph, before, after, events, seen }) {
  const beats = [];
  const add = (key, title, why, points) => {
    if (seen.has(key)) return;
    seen.add(key);
    beats.push({ key, title, why, points });
  };
  const ambulanceOf = (emergency) => after.ambulances.find(({ id }) => id === emergency.ambulanceId);

  for (const { type, emergency, congestion, decision } of events) {
    if (emergency?.id === FIRST) describeFirst(emergency);
    else if (emergency?.id === SECOND && emergency.ambulanceId) {
      const helper = ambulanceOf(emergency);
      add('second-call', `A second call: ${lower(emergency.severity)} accident`,
        `${helper.code} goes. It is the free ambulance that can get there first by road.`,
        [helper.position, emergency.position]);
    } else if (type === 'TRAFFIC_UPDATED' && congestion.length > 0) {
      const [jam] = congestion;
      const driving = after.ambulances.find(({ emergencyId }) => emergencyId === FIRST);
      add('jam', 'A traffic jam forms on its route',
        `Roads within ${jam.radiusMeters} m are now ${jam.multiplier} times slower.`,
        [driving.position, jam.position]);
    } else if (decision) {
      const { winner, loser, reason, junctionId } = decision;
      add('conflict', 'Two ambulances need different greens',
        `${winner.code} goes first. Reason: ${reason}. ${loser.code} has to wait at this junction.`,
        [graph.junctions.byId.get(junctionId).position,
          ...[winner, loser].map(({ ambulanceId }) => after.ambulances.find(({ id }) => id === ambulanceId).position)]);
    }
  }

  // A light that starts to change because the critical ambulance is close.
  const first = after.ambulances.find(({ emergencyId }) => emergencyId === FIRST);
  const changing = first && after.signals.find((signal, i) => (
    signal.corridorFor === first.id && signal.state === 'YELLOW' && before.signals[i].state === 'GREEN'
  ));
  if (changing) {
    const junction = graph.junctions.byId.get(changing.junctionId);
    add('signal', `The signal at ${junction.name} is turning green`,
      `${first.code} is under ${after.corridor.thresholdSeconds} seconds away. Cross traffic still gets yellow and all-red first, for safety.`,
      [first.position, junction.position]);
  }
  return beats;

  function describeFirst(emergency) {
    const { status, times, reroutes, hospitalName, routes, severity, position } = emergency;
    if (status === 'WAITING') {
      add('call', 'A critical cardiac call comes in', `A ${lower(severity)} patient goes to the front of the queue.`, [position]);
      return;
    }
    const ambulance = ambulanceOf(emergency);
    if (status === 'TO_PATIENT' && reroutes.length === 0) {
      add('dispatch', `${ambulance.code} is sent`,
        `Of all free ambulances, it has the shortest drive in current traffic: ${formatDuration(routes[0].seconds)}.`,
        [ambulance.position, position]);
    }
    if (reroutes.length > 0) {
      add('reroute', `${ambulance.code} takes another way`,
        `The new route is ${formatDuration(reroutes[0].savedSeconds)} faster than sitting in the jam. It only changes if that saves over 20 seconds and over 10%.`,
        [ambulance.position, position]);
    }
    if (status === 'ON_SCENE') {
      add('on-scene', `${ambulance.code} has reached the patient`,
        `It took ${formatDuration(times.atPatient - times.created)}. Treating and loading takes 3 minutes in this simulation.`, [position]);
    }
    if (status === 'TO_HOSPITAL') {
      const hospital = after.hospitals.find(({ id }) => id === emergency.hospitalId);
      add('to-hospital', `Now to ${hospitalName}`,
        'It is the closest hospital by road with a cardiac unit and a free bed.',
        [ambulance.position, nodePosition(hospital.nodeId)]);
    }
    if (status === 'COMPLETED') {
      add('arrival', 'The critical patient is at the hospital',
        `${formatDuration(times.atHospital - times.created)} after the call.`, [nodePosition(ambulance.nodeId)]);
    }
  }

  function nodePosition(nodeId) {
    const node = graph.nodes.get(nodeId);
    return [node.lat, node.lon];
  }
}
