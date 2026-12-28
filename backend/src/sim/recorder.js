// Saves emergencies in the background, so a slow database never slows the
// simulation. Each save holds the full emergency, so if several updates are
// waiting for one emergency, only the newest needs to be written.

export function createRecorder({ save, retryMs = 2000, onError = console.error }) {
  const pending = new Map(); // emergency id -> newest version
  let running = null;
  let stopped = false;

  async function writeAll() {
    while (pending.size > 0) {
      const [id, emergency] = pending.entries().next().value;
      pending.delete(id);
      try {
        await save(emergency);
      } catch (error) {
        onError(`Could not save emergency ${id}: ${error.message}`);
        if (!pending.has(id)) pending.set(id, emergency); // keep a newer version if there is one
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
    record(emergency) {
      pending.set(emergency.id, emergency);
      flush();
    },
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
