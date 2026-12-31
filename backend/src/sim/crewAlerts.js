// Tells a crew about a new call: a push message to its phones at once and again after 15 seconds, and an SMS after 10
// seconds without an answer. If all of that fails, the next crew is asked after 30 seconds, see core/offers.js.

import { isUnanswered } from '../core/offers.js';

const SMS_AFTER_MS = 10_000;
const AGAIN_AFTER_MS = 15_000;
const MAX_PHONES = 5; // of one ambulance

/**
 * @param {(ambulanceId: string) => object} options.ambulanceOf  { code, alertPhone }
 * @param {object} options.subscriptions  { listFor(ambulanceId), remove(endpoint) }
 */
export function createCrewAlerts({ getWorld, ambulanceOf, subscriptions, push = null, sms = null, onError = console.error }) {
  const told = new Set();
  const timers = new Set();
  const keyOf = ({ id, offer }) => `${id} ${offer.ambulanceId} ${offer.at}`;
  const isOpen = (id, key) => {
    const call = getWorld().emergencies.find((item) => item.id === id);
    return Boolean(call) && isUnanswered(call) && keyOf(call) === key;
  };
  const report = (what) => (error) => onError(`Could not tell a crew by ${what}: ${error.message}`);

  async function pushAll(ambulanceId) {
    if (!push) return;
    const phones = (await subscriptions.listFor(ambulanceId)).slice(0, MAX_PHONES);
    await Promise.all(phones.map(async ({ endpoint }) => {
      try {
        if (!(await push(endpoint))) await subscriptions.remove(endpoint);
      } catch (error) {
        report('push')(error); // the other phones still get it
      }
    }));
  }
  function later(ms, action) {
    const timer = setTimeout(() => { timers.delete(timer); action(); }, ms);
    timer.unref();
    timers.add(timer);
  }

  return {
    /** Called for every change of a call. */
    look(call) {
      if (!isUnanswered(call)) return;
      const key = keyOf(call);
      if (told.has(key)) return;
      told.add(key);
      if (told.size > 1000) told.delete(told.values().next().value);
      const { ambulanceId } = call.offer;
      pushAll(ambulanceId).catch(report('push'));
      later(SMS_AFTER_MS, () => {
        const { code, alertPhone } = ambulanceOf(ambulanceId) ?? {};
        if (sms && alertPhone && isOpen(call.id, key)) sms(alertPhone, `GoldenHour: new call for ${code}. Open the page and answer.`).catch(report('SMS'));
      });
      later(AGAIN_AFTER_MS, () => { if (isOpen(call.id, key)) pushAll(ambulanceId).catch(report('push')); });
    },
    stop() { for (const timer of timers) clearTimeout(timer); },
  };
}
