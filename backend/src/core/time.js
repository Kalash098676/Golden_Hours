// Simulated time moves in fixed steps. Signals count whole ticks, because
// whole numbers never pick up rounding errors.
export const TICKS_PER_SECOND = 10;
export const TICK_SECONDS = 1 / TICKS_PER_SECOND;
