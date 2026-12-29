// Splits an experiment over the processor's cores. Every trip has its own seed,
// so the result does not depend on how many cores there are.

import { availableParallelism } from 'node:os';
import { parentPort, Worker, workerData } from 'node:worker_threads';

/**
 * Starts the calling script again as several workers and collects their answers in order.
 * @param {string} script  import.meta.url of the calling script
 * @param {object} data    given to every worker
 */
export async function runOnAllCores(script, data) {
  const workers = Math.max(1, availableParallelism() - 2); // leave some room for other programs
  const parts = await Promise.all(Array.from({ length: workers }, (_, worker) => new Promise((resolve, reject) => {
    const thread = new Worker(new URL(script), { workerData: { data, worker, workers } });
    thread.once('message', resolve);
    thread.once('error', reject);
  })));
  return parts.flat().sort((a, b) => a.i - b.i).map(({ result }) => result);
}

/** Called inside a worker: does this worker's share of the list. */
export function answerAsWorker(itemsOf, work) {
  const { data, worker, workers } = workerData;
  const mine = itemsOf(data).map((item, i) => ({ item, i })).filter(({ i }) => i % workers === worker);
  parentPort.postMessage(mine.map(({ item, i }) => ({ i, result: work(item, data) })));
}
