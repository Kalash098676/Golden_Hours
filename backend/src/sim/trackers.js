// GPS trackers in vehicles: which one belongs to which ambulance, and what happens with each place they send.
// Places stay in memory, like those of phones. Only the pairing is saved, with the ambulance.

import { confirmAmbulance, loseLocation, releaseAmbulance, startGps } from '../core/duty.js';
import { moveByGps } from '../core/engine.js';
import { RuleError } from '../core/errors.js';
import { requireIdleAmbulance } from '../core/fleet.js';
import { isInside, serviceAreaOf } from '../core/routing/nearby.js';

const SILENT_MS = 30_000; // like a phone
const PARKED_SILENT_MS = 15 * 60_000; // with the engine off, trackers may report only every 10 minutes
const AFTER_ASSIGNED_MS = 60_000; // a parked one gets a call: time to start the engine and report
const MAX_UNKNOWN = 20;

export function createTrackers({ graph, runner, ambulances, serviceArea = serviceAreaOf(graph), now = Date.now, onError = console.error }) {
  const paired = new Map(); // tracker id -> { ambulanceId, goodAt, parked, seenAt, ignored }
  const unknown = new Map(); // tracker id -> when it was last heard, so that an admin finds a new one
  const live = (id) => runner.getWorld().ambulances.find((item) => item.id === id);
  const idOf = (ambulanceId) => [...paired].find(([, entry]) => entry.ambulanceId === ambulanceId)?.[0] ?? null;
  const newEntry = (ambulanceId) => ({ ambulanceId, goodAt: null, parked: false, seenAt: null, ignored: null });

  /** Changes the ambulance, and saves duty and mode if they are different then. */
  async function change(id, make) {
    const before = live(id);
    let ignored;
    runner.change((world) => {
      const result = make(world);
      ignored = result.ignored;
      return result;
    });
    const { duty, mode } = live(id);
    if (duty !== before.duty || mode !== before.mode) await ambulances.update(id, { duty, mode });
    return ignored;
  }

  return {
    /** The pairs that were saved. */
    load(fleet) {
      for (const { id, trackerId } of fleet) if (trackerId) paired.set(trackerId, newEntry(id));
    },
    has: (ambulanceId) => idOf(ambulanceId) !== null,

    /** @param {string | null} trackerId  null takes the tracker away */
    async pair(ambulanceId, trackerId) {
      const { code, duty } = live(ambulanceId);
      const old = idOf(ambulanceId);
      if (trackerId === old) return;
      requireIdleAmbulance(runner.getWorld(), ambulanceId);
      if (paired.has(trackerId)) throw new RuleError('This tracker already belongs to another ambulance');
      if (trackerId === null) runner.change((world) => releaseAmbulance(world, ambulanceId));
      else if (duty === 'NEW') runner.change((world) => confirmAmbulance(world, ambulanceId));
      runner.change((world) => loseLocation(world, ambulanceId)); // the old place came from somewhere else
      const { duty: newDuty, mode } = live(ambulanceId);
      await ambulances.update(ambulanceId, { trackerId, duty: newDuty, mode });
      paired.delete(old);
      if (trackerId !== null) {
        paired.set(trackerId, newEntry(ambulanceId));
        unknown.delete(trackerId);
      }
      return code;
    },
    /** The ambulance is out of service. */
    forget(ambulanceId) { paired.delete(idOf(ambulanceId)); },

    /** @param {object} message  from readTrackerMessage() @returns {Promise<string | null>}  why it was not used */
    async receive({ trackerId, parked, position, quality, ignored }) {
      const entry = paired.get(trackerId);
      if (!entry) {
        unknown.delete(trackerId);
        unknown.set(trackerId, now());
        if (unknown.size > MAX_UNKNOWN) unknown.delete(unknown.keys().next().value);
        return 'UNKNOWN_TRACKER';
      }
      const { ambulanceId: id } = entry;
      entry.seenAt = now();
      entry.ignored = ignored ?? null;
      if (ignored) return ignored;
      // A free vehicle outside is nobody's business. During a trip it must not get lost.
      if (!live(id).emergencyId && !isInside(serviceArea, position)) return (entry.ignored = 'OUTSIDE_AREA');
      try {
        if (live(id).duty === 'NEW' && live(id).mode !== 'GPS') await change(id, (world) => confirmAmbulance(world, id));
        const move = live(id).mode === 'GPS' ? moveByGps : startGps;
        entry.ignored = (await change(id, (world) => move(graph, world, id, position, quality))) ?? null;
      } catch (error) {
        if (!(error instanceof RuleError)) {
          onError(`Could not save the state of an ambulance with a tracker: ${error.message}`); // its place counts all the same
        } else return (entry.ignored = 'NOT_NOW');
      }
      if (entry.ignored) return entry.ignored;
      entry.goodAt = now();
      entry.parked = parked;
      return null;
    },

    /** Called every few seconds: a tracker that is silent for too long is not trusted any more. */
    checkSilent() {
      const world = runner.getWorld();
      for (const { ambulanceId, goodAt, parked } of paired.values()) {
        const ambulance = live(ambulanceId);
        if (ambulance?.mode !== 'GPS' || !ambulance.fresh) continue;
        const call = world.emergencies.find(({ id }) => id === ambulance.emergencyId);
        const until = Math.max((goodAt ?? 0) + (parked && !call ? PARKED_SILENT_MS : SILENT_MS), call?.times.assigned ? call.times.assigned * 1000 + AFTER_ASSIGNED_MS : 0);
        if (now() > until) runner.change((current) => loseLocation(current, ambulanceId));
      }
    },

    list: () => [
      ...[...paired].map(([trackerId, { ambulanceId, seenAt, goodAt, parked, ignored }]) => ({ trackerId, ambulanceId, seenAt, goodAt, parked, ignored })),
      ...[...unknown].map(([trackerId, seenAt]) => ({ trackerId, ambulanceId: null, seenAt, goodAt: null, parked: false, ignored: 'UNKNOWN_TRACKER' })),
    ],
  };
}
