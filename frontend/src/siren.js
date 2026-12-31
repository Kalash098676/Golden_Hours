// A loud sound and vibration until the crew answers. Browsers allow sound only after a tap on the page.

const EVERY_MS = 1400;

/** @returns {{ start, stop, unlock, isReady, close }} */
export function createSiren({ Audio = globalThis.AudioContext, vibrate = (pattern) => globalThis.navigator?.vibrate?.(pattern), onReady = () => {} } = {}) {
  let audio = null;
  let timer = null;
  const isReady = () => audio?.state === 'running';

  function sound() {
    vibrate([400, 150, 400]);
    if (!isReady()) return;
    [880, 1320, 880, 1320].forEach((pitch, i) => {
      const at = audio.currentTime + i * 0.25;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'square'; // louder on a small speaker than a soft tone
      tone.frequency.value = pitch;
      volume.gain.setValueAtTime(0.9, at);
      volume.gain.exponentialRampToValueAtTime(0.001, at + 0.23);
      tone.connect(volume).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.24);
    });
  }

  return {
    isReady,
    /** Call it from a tap. */
    async unlock() {
      if (!Audio || isReady()) return;
      try {
        audio ??= new Audio();
        await audio.resume();
        onReady(isReady());
      } catch { /* the phone still vibrates */ }
    },
    start() {
      if (timer) return;
      sound();
      timer = setInterval(sound, EVERY_MS);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      vibrate(0);
    },
    close() { this.stop(); audio?.close().catch(() => {}); audio = null; },
  };
}
