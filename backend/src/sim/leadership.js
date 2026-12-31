// Two servers, one decides. The leader renews its lease every few seconds. If it cannot, it stops deciding BEFORE the
// lease ends, and only after that can the other server take over. So both can stand still for a moment, but never both decide.

export const LEASE_MS = 15_000;
const RENEW_MS = 3000;
const MARGIN_MS = 3000;

/**
 * @param {object} options.lease  { take(), renew(term), release(term) }, see db/repositories/lease.js
 * @param {() => void} options.onLost  another server leads now. This one can never go on
 */
export function createLeadership({
  lease, onLost, leaseMs = LEASE_MS, renewMs = RENEW_MS, marginMs = MARGIN_MS, steady = () => performance.now(), wall = Date.now, onError = console.error,
}) {
  let term = null;
  let since = null; // when the newest lease was asked for: it began at that moment or later
  let lost = false;
  let timer = null;
  let asking = false;
  let failed = false;
  const now = () => ({ steady: steady(), wall: wall() });
  // Two clocks: one stands still while a computer sleeps, the other can be set back.
  const isLeading = () => term !== null && !lost && Math.max(steady() - since.steady, wall() - since.wall) < leaseMs - marginMs;

  async function renew() {
    if (asking || lost) return;
    asking = true;
    const asked = now();
    try {
      if (await lease.renew(term)) since = asked;
      else {
        lost = true;
        clearInterval(timer);
        onLost();
      }
      failed = false;
    } catch (error) {
      if (!failed) onError(`Could not renew the right to decide: ${error.message}`);
      failed = true;
    } finally {
      asking = false;
    }
  }

  return {
    isLeading,
    renew,
    getTerm: () => term,
    /** One try. @returns {Promise<boolean>} */
    async take() {
      const asked = now();
      const next = await lease.take();
      if (next === null) return false;
      [term, since] = [next, asked];
      timer = setInterval(renew, renewMs);
      return true;
    },
    async stop() {
      clearInterval(timer);
      const old = term;
      const mayRelease = old !== null && !lost;
      lost = true;
      if (mayRelease) await lease.release(old);
    },
  };
}
