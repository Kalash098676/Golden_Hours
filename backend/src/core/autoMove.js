// Moves simulated ambulances by themselves: everyone gets a waiting spot for
// this part of the day, and drives back to it after a trip. docs/planner.json
// shows how this was tested. Ambulances with a real driver are never moved.

import { canDispatch } from './duty.js';
import { blockOf } from './demand.js';
import { repositionAmbulance } from './engine.js';
import { waitingSpot } from './placement.js';
import { assign } from './redeploy.js';
import { secondsFrom } from './routing/search.js';
import { hourOfDay, travelTimesNow } from './traffic/travelTimes.js';

/** @returns {(world: object) => { world: object, events: object[] }} call it about once per simulated second */
export function createAutoMove(graph, planner) {
  let situation = '';
  let homes = new Map();

  function chooseHomes(world, own, block) {
    const spots = planner.spots(world.clock.dayType, block, own.length);
    const cost = travelTimesNow(graph, world);
    const { spots: chosen } = assign(own.map((ambulance) => {
      const from = secondsFrom(graph, waitingSpot(graph, ambulance), cost);
      return spots.map((id) => from.get(id) ?? 3600);
    }));
    homes = new Map(own.map(({ id }, i) => [id, spots[chosen[i]]]));
  }

  return function autoMove(world) {
    const own = world.ambulances.filter(({ duty }) => duty === 'SIMULATED');
    if (own.length === 0) return { world, events: [] };
    const block = blockOf(hourOfDay(world));
    const now = `${world.clock.dayType} ${block} ${own.map(({ id }) => id)}`;
    if (now !== situation) chooseHomes(world, own, block);
    situation = now;
    const events = [];
    let next = world;
    for (const ambulance of own.filter(canDispatch)) {
      const home = homes.get(ambulance.id);
      if (waitingSpot(graph, ambulance) === home) continue;
      const moved = repositionAmbulance(graph, next, ambulance.id, home);
      next = moved.world;
      events.push(...moved.events);
    }
    return { world: next, events };
  };
}
