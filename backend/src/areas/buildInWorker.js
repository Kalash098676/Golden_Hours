import { Worker } from 'node:worker_threads';
import { AreaError } from './osm.js';

const MOST_MEMORY_MB = 220; // a map that needs more fails alone, and not the whole server
const TIMEOUT_MS = 5 * 60_000;

/** Like buildArea(), in a thread of its own. @param {{ servers?: string[] }} [options] */
export function buildInWorker(input, options = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./buildWorker.js', import.meta.url), { workerData: { input, options }, resourceLimits: { maxOldGenerationSizeMb: MOST_MEMORY_MB } });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Building the map took too long')); }, TIMEOUT_MS);
    worker.once('message', ({ result, error, isFinal }) => {
      if (result) resolve({ ...result, file: Buffer.from(result.file) });
      else reject(isFinal ? new AreaError(error) : new Error(error));
    });
    worker.once('error', (error) => reject(new Error(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'This map needs too much memory. Choose a smaller radius.' : error.message)));
    worker.once('exit', () => { clearTimeout(timer); reject(new Error('The map builder stopped')); }); // does nothing after a result
  });
}
