// Reads the location of this phone and sends it every 2 seconds. Used by the
// page of an invited phone and by the driver page.

const SEND_EVERY_MS = 2000; // also while standing still, so the server knows the phone is there
const RESTART_MS = 2000;
const REFRESH_MS = 10_000; // a phone that does not move may report nothing, so it is asked again
export const SILENT_MS = 30_000; // the server gives up after the same time
export const BLOCKED = 1; // the browser's code for "no permission"

/**
 * @param {(real: number[]) => number[]|null} options.toSend  what the server may know. Null sends nothing.
 * @param {(position: number[], reading: { accuracy: number, capturedAt: number, sentAt: number, sequence: number }) => Promise} options.send
 *   the reading says how good and how old the place is. Both times are by the clock of this phone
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
  let reading = null; // of this position
  let sequence = now(); // grows by one each time, and a page that is loaded again starts higher
  let hadLocation = false;
  let sending = null;
  let active = true;
  let restart = null;
  let watch = null;
  let lastSent = now();
  let askedAt = now();

  function start() {
    askedAt = now();
    watch = geolocation.watchPosition(
      ({ coords: { latitude, longitude, accuracy, speed, heading }, timestamp }) => {
        if (!active) return;
        hadLocation = true;
        position = toSend([latitude, longitude]);
        reading = {
          accuracy, capturedAt: Math.min(Math.round(timestamp), now()),
          // Many devices do not know them, and one that stands still has no direction (NaN).
          ...(Number.isFinite(speed) && speed >= 0 && speed <= 100 && { speed }), ...(Number.isFinite(heading) && { heading }),
        };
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
      sequence += 1;
      await send(position, { ...reading, sentAt: now(), sequence });
      if (!active) return;
      lastSent = now();
      onSent();
    } catch (error) {
      if (active) onError(error);
    }
  }

  /** Asks for a new place without forgetting the last one. */
  function refresh() {
    geolocation.clearWatch(watch);
    clearTimeout(restart);
    start();
  }

  start();
  const timer = setInterval(() => {
    if (!keepLast && position && now() - Math.max(reading.capturedAt, askedAt) >= REFRESH_MS) refresh();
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
