// Handles one patient in two ways for the home page, outside the page's own thread.
// The road data is loaded only when a visitor asks for the first comparison.

import graphUrl from '../../../backend/data/graph.json?url';
import hospitalsUrl from '../../../backend/data/hospitals.json?url';
import waitingSpotsUrl from '../../../backend/data/waitingSpots.json?url';
import predictionsUrl from '../../../ml/output/predictions.json?url';
import { createTrials } from './trials.js';

async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
}
const ready = Promise.all([graphUrl, predictionsUrl, hospitalsUrl, waitingSpotsUrl].map(load))
  .then(([graphData, predictions, { hospitals }, waitingSpots]) => createTrials({ graphData, predictions, hospitals, waitingSpots }));
ready.catch(() => {}); // every request reports it

onmessage = async ({ data: { id, choice } }) => {
  try {
    postMessage({ id, result: (await ready)(choice) });
  } catch (error) {
    postMessage({ id, error: error.message });
  }
};
