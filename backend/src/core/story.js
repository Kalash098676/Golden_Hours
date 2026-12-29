// The demo's story: a fixed list of things that happen in the city. What
// follows from them (who drives, which light changes, who waits) is decided by
// the same engine as everywhere else, so nothing in the story is acted.

import { addCongestion, createEmergency, createWorld, DEFAULT_CORRIDOR, tick } from './engine.js';

export const FIRST = 'story-1'; // the critical patient
export const SECOND = 'story-2'; // the later, less urgent patient
export const MAX_STORY_SECONDS = 3600;

/** One list for everyone, so the demo and the tests start in the same city. */
export function cityFromSeed({ ambulances, hospitals, signals }) {
  return {
    ambulances: ambulances.map(({ code, homeNodeId }) => ({ id: code, code, nodeId: homeNodeId })),
    hospitals: hospitals.map((hospital) => ({ ...hospital, id: hospital.name, freeBeds: hospital.totalBeds })),
    signals,
  };
}

/** The same city, with its ambulances waiting at other spots. */
export function withSpots(city, nodeIds) {
  return { ...city, ambulances: city.ambulances.map((ambulance, i) => ({ ...ambulance, nodeId: nodeIds[i] })) };
}

/** The same story three times: normal signals, green corridor, and corridor with planned waiting spots. */
export function compareStory(graph, city, { script, plannedSpots }) {
  const trips = (place, corridorEnabled) => runStory(graph, place, script, { corridorEnabled }).trips;
  return { normal: trips(city, false), corridor: trips(city, true), planned: trips(withSpots(city, plannedSpots), true) };
}

/** @param {object[]} script  { at: seconds, emergency } or { at: seconds, congestion }, in order */
export function createStory(graph, city, script, { corridorEnabled = true } = {}) {
  return {
    script,
    next: 0, // position in the script
    world: createWorld(graph, { ...city, corridor: { ...DEFAULT_CORRIDOR, enabled: corridorEnabled } }),
  };
}

/** Adds what is due now, then moves the city forward by one tick. */
export function stepStory(graph, story) {
  let { world, next } = story;
  const events = [];
  for (; story.script[next]?.at <= world.simTime; next++) {
    const { emergency, congestion } = story.script[next];
    const result = emergency ? createEmergency(graph, world, emergency) : addCongestion(graph, world, congestion);
    world = result.world;
    events.push(...result.events);
  }
  const result = tick(graph, world);
  return { story: { ...story, next, world: result.world }, events: [...events, ...result.events] };
}

/** Runs the whole story at once. Returns each patient's trip and every event with its time. */
export function runStory(graph, city, script, options) {
  let story = createStory(graph, city, script, options);
  const patients = script.filter(({ emergency }) => emergency).length;
  const trips = {};
  const log = [];
  while (Object.keys(trips).length < patients) {
    if (story.world.simTime > MAX_STORY_SECONDS) throw new Error('The story did not finish in time');
    const step = stepStory(graph, story);
    story = step.story;
    for (const event of step.events) {
      log.push({ at: story.world.simTime, ...event });
      if (event.emergency?.status === 'COMPLETED') trips[event.emergency.id] = tripOf(event.emergency);
    }
  }
  return { trips, log };
}

const tripOf = ({ times, secondsAtRed, reroutes, hospitalName }) => ({
  totalSeconds: times.atHospital - times.created,
  responseSeconds: times.atPatient - times.created,
  secondsAtRed,
  reroutes: reroutes.length,
  hospitalName,
});
