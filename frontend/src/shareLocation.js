// Reads the location of this phone and sends it every 2 seconds. Used by the
// page of an invited phone and by the driver page.

const SEND_EVERY_MS = 2000; // also while standing still, so the server knows the phone is there
const RESTART_MS = 2000;
export const SILENT_MS = 30_000; // the server gives up after the same time
export const BLOCKED = 1; // the browser's code for "no permission"

/**
 * @param {(real: number[]) => number[]|null} options.toSend  what the server may know. Null sends nothing.
 * @param {(position: number[]) => Promise} options.send
 * @param {() => Promise} options.stop      tells the server that sharing has ended
 * @param {() => void} options.onSent
 * @param {(error: Error) => void} options.onError     sending failed; it tries again by itself
 * @param {(code: number) => void} options.onNoLocation  no permission, or no location to start with
 * @param {boolean} [options.keepLast]      true: during a gap, keep sending the last place.
 *   false: send nothing, so that an old place is never taken for a new one
 * @param {(silent: boolean) => void} [options.onSilent]  nothing was sent for 30 seconds, or it works again
 * @returns {() => Promise}  ends sharing
 */
export function shareLocation({
  toSend, send, stop, onSent, onError, onNoLocation, keepLast = true, onSilent = () => {},
  geolocation = navigator.geolocation, now = Date.now,
}) {
  let position = null;
  let hadLocation = false;
  let sending = null;
  let active = true;
  let restart = null;
  let watch = null;
  let lastSent = now();

  function start() {
    watch = geolocation.watchPosition(
      ({ coords: { latitude, longitude } }) => {
        if (!active) return;
        hadLocation = true;
        position = toSend([latitude, longitude]);
      },
      ({ code }) => {
        if (!active) return;
        if (code === BLOCKED || !hadLocation) {
          onNoLocation(code);
          return;
        }
        if (keepLast) return; // a short gap
        // Asking again also gives the place of a phone that did not move.
        position = null;
        geolocation.clearWatch(watch);
        clearTimeout(restart);
        restart = setTimeout(start, RESTART_MS);
      },
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 1000 },
    );
  }

  async function sendNow() {
    try {
      await send(position);
      if (!active) return;
      lastSent = now();
      onSent();
    } catch (error) {
      if (active) onError(error);
    }
  }

  start();
  const timer = setInterval(() => {
    if (position && !sending) sending = sendNow().finally(() => { sending = null; });
    onSilent(now() - lastSent >= SILENT_MS);
  }, SEND_EVERY_MS);

  return async function end() {
    if (!active) return;
    active = false;
    geolocation.clearWatch(watch);
    clearInterval(timer);
    clearTimeout(restart);
    await sending; // or a late position would put the phone back on the map
    await stop().catch(() => {}); // the server also forgets silent phones by itself
  };
}
