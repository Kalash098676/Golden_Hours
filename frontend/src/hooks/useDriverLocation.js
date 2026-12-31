import { useCallback, useEffect, useRef, useState } from 'react';
import { setDriverLocation, stopDriverLocation } from '../api/rest.js';
import { isInArea } from '../map/shift.js';
import { keepScreenOn } from '../screenLock.js';
import { BLOCKED, shareLocation } from '../shareLocation.js';

/**
 * Where the driver's ambulance is: from this phone's GPS, from a tap on the
 * map, or from the simulator. Nothing is read before share() is called.
 */
export function useDriverLocation() {
  const [sharing, setSharing] = useState(false);
  const [silent, setSilent] = useState(false);
  const [picking, setPicking] = useState(false);
  const [problem, setProblem] = useState(null); // 'blocked', 'unavailable' or 'outside'
  const [error, setError] = useState(''); // from the server
  const [screenOn, setScreenOn] = useState(null); // null: not known yet
  const end = useRef(null);

  const stop = useCallback(async (reason = null) => {
    const endNow = end.current;
    end.current = null;
    setSharing(false);
    setSilent(false);
    setProblem(reason);
    await endNow?.();
  }, []);
  useEffect(() => () => { end.current?.(); }, []);
  useEffect(() => {
    if (!sharing) return undefined;
    setScreenOn(null);
    return keepScreenOn({ onChange: setScreenOn });
  }, [sharing]);

  const share = useCallback(async () => {
    await stop();
    setError('');
    if (!navigator.geolocation) {
      setProblem('unavailable');
      return;
    }
    setSharing(true);
    end.current = shareLocation({
      toSend(real) {
        if (isInArea(real)) return real;
        stop('outside'); // a place outside the simulated area never leaves the phone
        return null;
      },
      async send(position, reading) {
        const answer = await setDriverLocation({ mode: 'GPS', position, ...reading });
        if (answer?.ignored) throw new Error(answer.message); // tried again with the next reading
      },
      stop: stopDriverLocation,
      onSent: () => setError(''),
      onError: (failure) => setError(failure.message),
      onNoLocation: (code) => stop(code === BLOCKED ? 'blocked' : 'unavailable'),
      keepLast: false,
      onSilent: setSilent,
    });
  }, [stop]);

  /** The simulator moves the ambulance, from `position` or from where it is now. */
  const demo = useCallback(async (position) => {
    setPicking(false);
    await stop();
    try {
      await setDriverLocation({ mode: 'DEMO', position });
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, [stop]);

  const pick = useCallback(async () => { await stop(); setPicking(true); }, [stop]);
  const cancel = useCallback(() => stop(), [stop]);
  const stopPicking = useCallback(() => setPicking(false), []);

  return { sharing, silent, screenOn, picking, problem, error, share, demo, pick, stopPicking, cancel };
}
