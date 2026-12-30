// Tells a hospital about a new critical patient: which patients are new, and an optional sound.

export const criticalIds = (incoming) => incoming.filter(({ severity }) => severity === 1).map(({ id }) => id);

/**
 * The alerts to show after an update. An alert stays until someone has seen it, or the patient is
 * no longer critical or on the way.
 * @param {string[] | null} before  critical patients at the last update, or null at the first one:
 *   whoever opens the page sees them in the list anyway
 * @param {string[]} alerts  ids that are shown now
 * @returns {{ alerts: string[], isNew: boolean }}
 */
export function updateAlerts(before, alerts, now) {
  const added = before === null ? [] : now.filter((id) => !before.includes(id));
  return { alerts: [...alerts.filter((id) => now.includes(id) && !added.includes(id)), ...added], isNew: added.length > 0 };
}

/**
 * Two short tones. Call it from a click, because browsers allow sound only after one.
 * @returns {{ play: () => void, close: () => void } | null}  null if the browser has no sound
 */
export function createChime(Audio = globalThis.AudioContext) {
  if (!Audio) return null;
  const audio = new Audio();
  return {
    play() {
      audio.resume();
      [660, 880].forEach((pitch, i) => {
        const start = audio.currentTime + i * 0.22;
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        tone.frequency.value = pitch;
        volume.gain.setValueAtTime(0.25, start);
        volume.gain.exponentialRampToValueAtTime(0.001, start + 0.2); // without this it ends with a click
        tone.connect(volume).connect(audio.destination);
        tone.start(start);
        tone.stop(start + 0.2);
      });
    },
    close() { audio.close(); },
  };
}
