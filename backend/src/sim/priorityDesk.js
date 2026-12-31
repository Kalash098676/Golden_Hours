// Asks traffic signals for priority and writes down what really came back. It talks to any controller that has
// send(), observe() and cancel(). Only a simulated one exists. Nothing here can touch a real signal.
//
// A request is never "green" because we asked for it: only what the controller reports about the light itself counts.

import { RuleError } from '../core/errors.js';
import { junctionsAhead } from '../core/signals/corridor.js';
import { NONE, priorityFor } from '../core/signals/policy.js';
import { isLost } from '../core/duty.js';
import { travelTimesNow } from '../core/traffic/travelTimes.js';

export const STATES = {
  SENT: 'SENT', // no answer yet
  ACKNOWLEDGED: 'ACKNOWLEDGED', // the controller has it, and decides
  APPROVED: 'APPROVED', // it will help, but the light is not green for this direction
  ACTIVE: 'ACTIVE', // the controller reports green for this direction, and holds it for this ambulance
  REJECTED: 'REJECTED',
  OFFLINE: 'OFFLINE', // no answer in time: nobody knows what the light does
  EXPIRED: 'EXPIRED',
  PASSED: 'PASSED', // no longer needed
  CANCELLED: 'CANCELLED', // by a dispatcher, and the controller confirmed it
};
const ENDED = new Set(['REJECTED', 'EXPIRED', 'PASSED', 'OFFLINE', 'CANCELLED']);
const KEEP_ENDED = 20;
const RETRY_MS = 15_000; // a junction that refused or was silent is not asked again at once

/** Which ambulance needs which junction soon. Only ambulances with a patient's call, and only by the rules for its urgency. */
export function neededSignals(graph, world) {
  if (world.realTime || !world.corridor.enabled) return [];
  const cost = travelTimesNow(graph, world);
  return world.ambulances.filter((ambulance) => ambulance.route && ambulance.emergencyId && !isLost(ambulance)).flatMap((ambulance) => {
    const { severity } = world.emergencies.find(({ id }) => id === ambulance.emergencyId);
    if (priorityFor(severity, world.corridor) === NONE) return [];
    return junctionsAhead(graph, ambulance.route, world.corridor.thresholdSeconds, cost).map(({ junctionId, phase, etaSeconds }) => ({
      ambulanceId: ambulance.id, code: ambulance.code, emergencyId: ambulance.emergencyId, severity,
      junctionId, junctionName: graph.junctions.byId.get(junctionId).name, phase, etaSeconds: Math.round(etaSeconds),
    }));
  });
}

/**
 * @param {object | null} options.controller  { kind, send(request), observe(request), cancel(request) }, all may return a promise. Null: there is none
 * @param {() => object[]} options.getNeeded  from neededSignals()
 * @param {(requests: object[]) => void} options.onChange
 * @param {(request: object) => void} options.onEnd  for the log. It has every step with its time
 */
export function createPriorityDesk({ controller, getNeeded, onChange = () => {}, onEnd = () => {}, now = Date.now, timeoutMs = 3000, lifeMs = 120_000 }) {
  const open = new Map(); // key -> request
  let ended = [];
  const unwanted = new Set(); // cancelled by a person: not asked again by itself
  let count = 0;
  let checking = false;
  const keyOf = ({ ambulanceId, junctionId, emergencyId }) => `${ambulanceId} ${junctionId} ${emergencyId}`;
  const list = () => [...[...open.values()].toReversed(), ...ended].map((request) => ({ ...request, steps: [...request.steps] }));

  function move(request, state, reason = null) {
    if (request.state === state && request.reason === reason) return;
    Object.assign(request, { state, reason });
    request.steps.push({ state, reason, at: now() });
    if (ENDED.has(state)) {
      open.delete(keyOf(request));
      ended = [request, ...ended].slice(0, KEEP_ENDED);
      onEnd(request);
    }
    onChange(list());
  }

  /** Any fault and any silence of the controller ends in OFFLINE, never in a guess. */
  async function ask(what) {
    let timer;
    const silence = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    try {
      return await Promise.race([Promise.resolve().then(what), silence]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function submit(needed) {
    if (!controller) throw new RuleError('No signal controller is connected', 'NO_CONTROLLER');
    const known = open.get(keyOf(needed));
    if (known) {
      known.etaSeconds = needed.etaSeconds;
      return { request: known, isNew: false };
    }
    const request = { ...needed, id: `${now()}-${++count}`, controller: controller.kind, state: 'NEW', reason: null, steps: [], expiresAt: now() + lifeMs };
    open.set(keyOf(needed), request); // before waiting, so that a second one in the meantime is not sent
    move(request, STATES.SENT);
    const answer = await ask(() => controller.send(request));
    if (ENDED.has(request.state)) return { request, isNew: true };
    if (!answer) move(request, STATES.OFFLINE);
    else if (answer.accepted !== true) move(request, STATES.REJECTED, answer.reason ?? null);
    else move(request, STATES.ACKNOWLEDGED);
    return { request, isNew: true };
  }

  async function look(request) {
    if (request.state === STATES.SENT) return;
    const seen = await ask(() => controller.observe(request));
    if (ENDED.has(request.state)) return;
    if (!seen) move(request, STATES.OFFLINE);
    else if (seen.decision === 'REJECTED') move(request, STATES.REJECTED, seen.reason ?? null);
    else if (seen.decision === 'APPROVED') move(request, seen.isGreen === true ? STATES.ACTIVE : STATES.APPROVED);
    else move(request, STATES.ACKNOWLEDGED, seen.reason ?? null);
  }

  return {
    kind: controller?.kind ?? null,
    list,
    submit,
    /** A person asks. Only for a junction that this ambulance really reaches soon. */
    async request({ ambulanceId, junctionId }) {
      if (!controller) throw new RuleError('No signal controller is connected', 'NO_CONTROLLER');
      const needed = getNeeded().find((item) => item.ambulanceId === ambulanceId && item.junctionId === junctionId);
      if (!needed) throw new RuleError('This ambulance does not need this signal soon, or its patient is not urgent enough');
      unwanted.delete(keyOf(needed));
      return submit(needed);
    },
    /** Without a clear yes of the controller nobody knows what the light does, so that is what the list says. */
    async cancel(id) {
      const request = [...open.values()].find((item) => item.id === id);
      if (!request) throw new RuleError('This request has already ended');
      unwanted.add(keyOf(request));
      if (unwanted.size > 500) unwanted.delete(unwanted.values().next().value);
      const answer = await ask(() => controller.cancel(request));
      if (!ENDED.has(request.state)) move(request, answer?.cancelled === true ? STATES.CANCELLED : STATES.OFFLINE);
      return request;
    },
    /** Called about once a second. */
    async check() {
      if (!controller || checking) return;
      checking = true;
      try {
        const needed = new Map(getNeeded().map((item) => [keyOf(item), item]));
        for (const request of [...open.values()]) {
          if (!needed.has(keyOf(request))) move(request, STATES.PASSED);
          else if (now() >= request.expiresAt) move(request, STATES.EXPIRED);
        }
        const asked = (key) => ended.some((request) => keyOf(request) === key && now() - request.steps.at(-1).at < RETRY_MS);
        await Promise.all([...needed].map(([key, item]) => (open.has(key) || (!asked(key) && !unwanted.has(key)) ? submit(item) : null)));
        await Promise.all([...open.values()].map(look));
      } finally {
        checking = false;
      }
    },
  };
}
