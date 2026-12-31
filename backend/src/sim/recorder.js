// Saves records in the background, so a slow database never slows the
// simulation. Each save holds the full record, so if several updates are
// waiting for one id, only the newest needs to be written.

export function createRecorder({ save, retryMs = 2000, onError = console.error }) {
  const pending = new Map(); // record id -> { item, since } of the newest version
  const waiting = new Map(); // record id -> functions to call once it is saved
  let writing = null; // [id, entry]
  let running = null;
  let stopped = false;

  function settle(id) {
    for (const resolve of waiting.get(id) ?? []) resolve(true);
    waiting.delete(id);
  }

  async function writeAll() {
    while (pending.size > 0) {
      const [id, entry] = pending.entries().next().value;
      pending.delete(id);
      writing = [id, entry];
      try {
        await save(entry.item);
        writing = null;
        if (!pending.has(id)) settle(id);
      } catch (error) {
        onError(`Could not save record ${id}: ${error.message}`);
        writing = null;
        // Keeps a newer version if there is one, and how long it has been waiting.
        pending.set(id, { item: pending.get(id)?.item ?? entry.item, since: entry.since });
        if (stopped) return;
        await new Promise((resolve) => setTimeout(resolve, retryMs));
      }
    }
  }

  function flush() {
    running ??= writeAll().finally(() => { running = null; });
    return running;
  }

  return {
    record(item) {
      pending.set(item.id, { item, since: pending.get(item.id)?.since ?? Date.now() });
      flush();
    },
    /** @returns {Promise<boolean>}  true once the newest version is saved, false if that takes too long */
    waitUntilSaved(id, timeoutMs = 3000) {
      if (!pending.has(id) && writing?.[0] !== id) return Promise.resolve(true);
      return new Promise((resolve) => {
        const list = waiting.get(id) ?? [];
        waiting.set(id, list);
        const timer = setTimeout(() => {
          list.splice(list.indexOf(done), 1);
          resolve(false);
        }, timeoutMs);
        const done = (saved) => { clearTimeout(timer); resolve(saved); };
        list.push(done);
      });
    },
    /** Whether something has been waiting for longer than this, so the database may be down. */
    isLate: (ms) => [writing?.[1], ...pending.values()].some((entry) => entry && Date.now() - entry.since >= ms),
    /** Writes what is left. Gives up after timeoutMs so shutdown cannot hang. */
    async stop(timeoutMs = 3000) {
      stopped = true;
      let timer;
      const timeout = new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); });
      await Promise.race([flush(), timeout]);
      clearTimeout(timer);
    },
  };
}
