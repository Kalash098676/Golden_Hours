import { Worker } from 'node:worker_threads';
import { AreaError, DownloadError, UploadError } from './osm.js';

// A map that needs more fails alone, and not the whole server. 5 km in the middle of Mumbai with a margin of 1 km needs
// about 130 MB. Without the second limit the thread takes 60 MB more than it needs.
const LIMITS = { maxOldGenerationSizeMb: 180, maxYoungGenerationSizeMb: 16 };
const TIMEOUT_MS = 5 * 60_000;
const KINDS = { AreaError, DownloadError, UploadError }; // an error loses its class on the way out of a thread

/** Like buildArea(), in a thread of its own. @param {{ servers?: string[] }} [options] */
export function buildInWorker(input, options = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./buildWorker.js', import.meta.url), { workerData: { input, options }, resourceLimits: LIMITS });
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Building the map took too long')); }, TIMEOUT_MS);
    worker.once('message', ({ result, error, kind }) => {
      if (result) resolve({ ...result, file: Buffer.from(result.file) });
      else reject(new (KINDS[kind] ?? Error)(error));
    });
    worker.once('error', (error) => reject(new Error(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'This map needs too much memory. Choose a smaller radius.' : error.message)));
    worker.once('exit', () => { clearTimeout(timer); reject(new Error('The map builder stopped')); }); // does nothing after a result
  });
}
