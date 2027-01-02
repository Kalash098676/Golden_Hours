// Builds a map next to the server, so that the calls of other areas go on meanwhile.

import { parentPort, workerData } from 'node:worker_threads';
import { buildArea } from './buildArea.js';

try {
  parentPort.postMessage({ result: await buildArea(workerData.input, workerData.options) });
} catch (error) {
  parentPort.postMessage({ error: error.message, kind: error.name });
}
