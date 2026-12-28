// Seeded random numbers (the "mulberry32" algorithm). The same seed always
// gives the same sequence, so a run can be repeated exactly.
// Good for simulations. Never use it for passwords or tokens.

/** @param {number} seed */
export function createRng(seed) {
  let state = seed >>> 0;

  /** Next number from 0 up to, but not including, 1. */
  function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    /** Whole number from min to max, including both. */
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    /** One item from a list. */
    pick: (items) => items[Math.floor(next() * items.length)],
  };
}
