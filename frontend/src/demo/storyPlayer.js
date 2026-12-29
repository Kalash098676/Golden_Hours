// Plays the story at a pace people can follow: slowly while a caption is being
// read, quickly in between. The pace only decides how many ticks run, never
// what happens in them.

import { createStory, FIRST, stepStory } from '../../../backend/src/core/story.js';
import { TICK_SECONDS } from '../../../backend/src/core/time.js';
import { findBeats } from './beats.js';

export const READ_MS = 4600; // the shortest time a caption stays
const READING_SPEED = 3;
const DRIVING_SPEED = 32;
const ON_SCENE_SPEED = 75; // nothing to see while the patient is treated
const UPDATE_MS = 200;

/**
 * @param {Function} [describe]  finds the captions in one tick, see beats.js
 * @param {string} [lastKey]  the caption that ends the story
 */
export function createStoryPlayer({
  graph, city, script, describe = findBeats, lastKey = 'arrival', onEvents, onState, onBeat, onFinish,
}) {
  let story = createStory(graph, city, script);
  let waiting = []; // captions that come up while another one is still being read
  let held = []; // events that belong to those captions, so the map does not run ahead
  let sinceBeat = READ_MS;
  let sinceUpdate = 0;
  let unspent = 0;
  let finished = false;
  let paused = false;
  const seen = new Set();

  function showNext() {
    if (waiting.length === 0 || sinceBeat < READ_MS) return;
    onBeat(waiting.shift());
    if (held.length > 0) onEvents(held);
    held = [];
    sinceBeat = 0;
  }

  function speed() {
    if (sinceBeat < READ_MS) return READING_SPEED;
    const emergency = story.world.emergencies.find(({ id }) => id === FIRST);
    return emergency?.status === 'ON_SCENE' ? ON_SCENE_SPEED : DRIVING_SPEED;
  }

  return {
    getWorld: () => story.world,
    setPaused: (next) => { paused = next; },
    step(elapsedMs) {
      if (finished || paused) return;
      const elapsed = Math.min(elapsedMs, 500); // after a frozen tab, do not jump ahead
      sinceBeat += elapsed;
      showNext();
      unspent += (elapsed / 1000) * speed();
      // The city stands still until every caption so far has been shown.
      while (unspent >= TICK_SECONDS && waiting.length === 0 && !seen.has(lastKey)) {
        const before = story.world;
        const result = stepStory(graph, story);
        story = result.story;
        unspent -= TICK_SECONDS;
        waiting = describe({ graph, before, after: story.world, events: result.events, seen });
        if (waiting.length > 0) held = result.events;
        else if (result.events.length > 0) onEvents(result.events);
        showNext();
      }
      if (waiting.length > 0) unspent = 0;
      sinceUpdate += elapsed;
      if (sinceUpdate >= UPDATE_MS) {
        sinceUpdate = 0;
        onState(story.world);
      }
      if (seen.has(lastKey) && waiting.length === 0 && sinceBeat >= READ_MS) {
        finished = true;
        onFinish();
      }
    },
  };
}
