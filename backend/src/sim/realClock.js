// UTC time for trips of real ambulances. The clock of a computer can be corrected while
// it runs. If it is set back, this one goes on evenly, so no trip becomes shorter.

/** @param {number} options.from  seconds since 1970; what is saved may already be this late */
export function createRealClock({ from = 0, wall = Date.now, steady = () => performance.now() } = {}) {
  let time = from * 1000;
  let seen = steady();
  return {
    /** @param {boolean} [mayGoBack]  no call is open, so nothing depends on the old time */
    now(mayGoBack = false) {
      const steadyNow = steady();
      time = mayGoBack ? wall() : Math.max(wall(), time + steadyNow - seen);
      seen = steadyNow;
      return time / 1000;
    },
  };
}
