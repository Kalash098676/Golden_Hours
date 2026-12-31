// What the driver pressed, kept on this phone until the server has it. Everything goes through here, also with a good
// network, so that it always arrives once and in order. Only codes are kept: no place and no name.

const KEY = 'goldenhour.steps';
const RETRY_MS = 3000;
const MAX_AGE_MS = 24 * 3600 * 1000;
const NEXT = { TO_PATIENT: 'ON_SCENE', ON_SCENE: 'TO_HOSPITAL', TO_HOSPITAL: 'DONE' };

/** The step the driver is at, with what the server does not know yet. DONE: the arrival at the hospital was pressed. */
export function stepOf(job, waiting) {
  let { status } = job;
  for (const item of waiting) if (item.emergencyId === job.id && item.step === status) status = NEXT[status];
  return status;
}

/**
 * @param {string} options.owner  the login. What another driver left behind on this phone is never sent
 * @param {(item: object, agoSeconds: number) => Promise} options.send
 *   its error has a `code` or `status` if the server answered. Without one, the network failed
 * @param {(change: { waiting: object[], refused: string | null }) => void} options.onChange
 *   refused: the server said no, so the driver has to know
 */
export function createStepQueue({ owner, send, onChange, storage = globalThis.localStorage, now = Date.now, retryMs = RETRY_MS }) {
  let waiting = load();
  let refused = null;
  let sending = null;
  let stopped = false;

  function load() {
    try {
      const saved = JSON.parse(storage.getItem(KEY));
      return saved?.owner === owner ? saved.items.filter(({ pressedAt }) => now() - pressedAt < MAX_AGE_MS) : [];
    } catch {
      return []; // blocked or damaged storage: the queue then lasts until the page closes
    }
  }
  function change(next, why = refused) {
    waiting = next;
    refused = why;
    try {
      if (waiting.length > 0) storage.setItem(KEY, JSON.stringify({ owner, items: waiting }));
      else storage.removeItem(KEY);
    } catch { /* see load() */ }
    if (!stopped) onChange({ waiting, refused });
  }

  async function sendAll() {
    while (waiting.length > 0 && !stopped) {
      const [item] = waiting;
      try {
        await send(item, Math.max(0, Math.round((now() - item.pressedAt) / 100) / 10));
        change(waiting.filter((each) => each !== item));
      } catch ({ status, code, message }) {
        const later = !status || status >= 500 || status === 429 || status === 401 || code === 'TOO_EARLY';
        if (later) return;
        if (code === 'STEP_DONE') change(waiting.filter((each) => each !== item)); // it had arrived already
        else {
          // What was pressed after a refused step depends on it. Left here, it would block everything behind it.
          const goesToo = (each) => (item.step || code === 'CALL_OVER') && each.emergencyId === item.emergencyId;
          change(waiting.filter((each) => each !== item && !goesToo(each)), message);
        }
      }
    }
  }
  const flush = () => { sending ??= sendAll().finally(() => { sending = null; }); return sending; };
  const timer = setInterval(flush, retryMs);

  return {
    getWaiting: () => waiting,
    /** @param {object} item  { emergencyId, step } or { emergencyId, severity, reason } */
    add(item) {
      if (item.step && waiting.some(({ emergencyId, step }) => emergencyId === item.emergencyId && step === item.step)) return flush();
      change([...waiting, { ...item, pressedAt: now() }], null);
      return flush();
    },
    flush,
    stop() { stopped = true; clearInterval(timer); },
  };
}
