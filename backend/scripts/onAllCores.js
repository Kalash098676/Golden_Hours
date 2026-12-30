// Splits an experiment over the processor's cores. Every trip has its own seed,
// so the result does not depend on how many cores there are.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { parentPort, Worker, workerData } from 'node:worker_threads';

const FOLDER = new URL('../.unfinished/', import.meta.url);

/**
 * Starts the calling script again as several workers and collects their answers in order.
 * @param {string} script  import.meta.url of the calling script
 * @param {object} data    given to every worker
 * @param {number} [options.total]  number of items. Then progress is shown, every answer is
 *   saved at once, and after a power cut the same command goes on where it stopped.
 */
export async function runOnAllCores(script, data, { total } = {}) {
  const save = total ? unfinishedFile(script, data) : null;
  const answers = save?.load() ?? new Map();
  if (answers.size > 0) console.log(`Going on after ${answers.size} of ${total}`);
  const workers = Math.max(1, availableParallelism() - 2); // leave some room for other programs
  const queue = { next: 0, done: new Set(answers.keys()) };
  const started = Date.now();
  let fresh = 0;
  let shown = started;
  await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
    const thread = new Worker(new URL(script), { workerData: { data } });
    const giveWork = () => {
      while (queue.done.has(queue.next)) queue.next += 1;
      thread.postMessage(queue.next++); // the worker ends when there is no such item
    };
    thread.on('message', ({ i, result, ready }) => {
      if (!ready) {
        answers.set(i, result);
        save?.add(i, result);
        fresh += 1;
        if (total && Date.now() - shown > 30_000) {
          shown = Date.now();
          const minutes = ((shown - started) / 60_000 / fresh) * (total - answers.size);
          console.log(`${answers.size} of ${total}, about ${Math.ceil(minutes)} more minutes`);
        }
      }
      giveWork();
    });
    thread.once('error', reject);
    thread.once('exit', resolve);
  })));
  save?.remove();
  return [...answers].sort(([a], [b]) => a - b).map(([, result]) => result);
}

function unfinishedFile(script, data) {
  mkdirSync(FOLDER, { recursive: true });
  // Changed code or changed data must not go on with old answers.
  const hash = createHash('sha256').update(readFileSync(new URL(script))).update(JSON.stringify(data));
  const core = new URL('../src/core/', import.meta.url);
  for (const name of readdirSync(core, { recursive: true }).filter((each) => each.endsWith('.js')).sort()) hash.update(readFileSync(new URL(name.replaceAll('\\', '/'), core)));
  const key = hash.digest('hex').slice(0, 16);
  const file = new URL(`${key}.jsonl`, FOLDER);
  return {
    load() {
      if (!existsSync(file)) return new Map();
      return new Map(readFileSync(file, 'utf8').split('\n').flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return []; // the last line can be cut off
        }
      }));
    },
    add: (i, result) => appendFileSync(file, `\n${JSON.stringify([i, result])}`),
    remove: () => rmSync(file, { force: true }),
  };
}

/** Called inside a worker: does one item after the other until none is left. */
export function answerAsWorker(itemsOf, work) {
  const { data } = workerData;
  const items = itemsOf(data);
  parentPort.on('message', (i) => {
    if (i >= items.length) parentPort.close();
    else parentPort.postMessage({ i, result: work(items[i], data) });
  });
  parentPort.postMessage({ ready: true });
}
