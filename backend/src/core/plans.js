// Demo plans for hospitals. Nobody pays anything: a plan only limits how many
// ambulances a hospital can add. It never touches trips or logins.

import { RuleError } from './errors.js';

const DAY_MS = 24 * 3600 * 1000;

export const PLANS = {
  trial: { name: 'Trial', ambulances: 5, days: 14 }, // 5, because a registration can bring that many
  basic: { name: 'Basic', ambulances: 8, days: 30 },
  pro: { name: 'Pro', ambulances: 12, days: 30 },
};

/** @param {number} now  real time in milliseconds */
export const startPlan = (key, now) => ({ key, endsAt: new Date(now + PLANS[key].days * DAY_MS).toISOString() });

export function choosePlan(key, now) {
  if (key === 'trial') throw new RuleError('The trial is only for new hospitals');
  return startPlan(key, now);
}

export const isExpired = ({ endsAt }, now) => Date.parse(endsAt) <= now;

/** The only thing a plan can refuse. */
export function requirePlanRoom(plan, ambulanceCount, now) {
  if (isExpired(plan, now)) throw new RuleError('Your demo plan has expired. Choose a plan to add ambulances.');
  const { name, ambulances } = PLANS[plan.key];
  if (ambulanceCount >= ambulances) throw new RuleError(`The ${name} plan has room for ${ambulances} ambulances`);
}
