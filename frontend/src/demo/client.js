/**
 * Starts the demo's worker. Commands are answered with a promise, like requests
 * to the server; everything that happens arrives through onMessage.
 */
export function openLocalSim({ onMessage, onFail }) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const waiting = new Map(); // id -> { resolve, reject }
  let lastId = 0;

  worker.onmessage = ({ data }) => {
    if (data.type === 'failed') onFail();
    else if (data.type === 'answer') {
      const { resolve, reject } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error === undefined) resolve(data.result);
      else reject(new Error(data.error));
    } else onMessage(data);
  };
  worker.onerror = onFail;

  return {
    send(command, payload) {
      return new Promise((resolve, reject) => {
        const id = ++lastId;
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, command, payload });
      });
    },
    close: () => worker.terminate(),
  };
}
