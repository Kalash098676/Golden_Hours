// With real ambulances, one damaged call must not stop the help for all others.
// Each step of a tick then runs alone: if it fails, everything it touched is
// put back, and the call gets a mark that the dispatcher sees. The step is
// tried again every few seconds. A simulation stops instead, because there a
// failure is a mistake in the program.

import { TICKS_PER_SECOND } from './time.js';

const TRY_AGAIN_TICKS = 5 * TICKS_PER_SECOND;

export const isStuck = ({ problems }) => problems?.length > 0;

/**
 * @param {boolean} isolate  false: run the step and let it fail
 * @param {(target: object, error: Error) => void} onFailure  once for each new mark
 * @returns {(step: string, target: object, touched: object[], run: () => void) => void}
 *   target: the call (or ambulance) that gets the mark. touched: what `run` may change, already copies of this tick
 */
export function createIsolation({ isolate, tick, onFailure }) {
  if (!isolate) return (step, target, touched, run) => run();
  return function runAlone(step, target, touched, run) {
    const failedBefore = target.problems?.includes(step);
    if (failedBefore && tick % TRY_AGAIN_TICKS !== 0) return;
    const before = touched.map((item) => ({ ...item }));
    try {
      run();
      if (failedBefore) target.problems = target.problems.filter((item) => item !== step);
    } catch (error) {
      touched.forEach((item, i) => {
        for (const key of Object.keys(item)) delete item[key];
        Object.assign(item, before[i]);
      });
      if (failedBefore) return;
      target.problems = [...(target.problems ?? []), step];
      onFailure(target, error);
    }
  };
}
