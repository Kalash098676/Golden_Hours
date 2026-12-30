// Runs the simulation outside the page's own thread, so the map stays smooth.
// The road data is loaded only here, when someone opens the demo.

import demandUrl from '../../../backend/data/demand.json?url';
import graphUrl from '../../../backend/data/graph.json?url';
import hospitalsUrl from '../../../backend/data/hospitals.json?url';
import storyUrl from '../../../backend/data/story.json?url';
import waitingSpotsUrl from '../../../backend/data/waitingSpots.json?url';
import predictionsUrl from '../../../ml/output/predictions.json?url';
import { createLocalSim } from './localSim.js';

const LOOP_MS = 50;

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}

const ready = Promise.all([graphUrl, predictionsUrl, hospitalsUrl, storyUrl, demandUrl, waitingSpotsUrl].map(load))
  .then(([graphData, predictions, { hospitals }, story, demand, waitingSpots]) => {
    const sim = createLocalSim({ graphData, predictions, hospitals, story, demand, waitingSpots, send: (message) => postMessage(message) });
    sim.start();
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const elapsed = now - last;
      last = now;
      try {
        sim.step(elapsed);
      } catch (error) {
        clearInterval(timer); // a broken world must not keep running
        console.error(error);
        postMessage({ type: 'failed' });
      }
    }, LOOP_MS);
    return sim;
  });
ready.catch((error) => {
  console.error('The demo could not start', error);
  postMessage({ type: 'failed' });
});

onmessage = async ({ data: { id, command, payload } }) => {
  try {
    postMessage({ type: 'answer', id, result: (await ready).run(command, payload) });
  } catch (error) {
    postMessage({ type: 'answer', id, error: error.message });
  }
};
