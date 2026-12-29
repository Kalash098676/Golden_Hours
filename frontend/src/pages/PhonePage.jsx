import { useEffect, useRef, useState } from 'react';
import { pausePhone, sendPhonePosition } from '../api/rest.js';
import Logo from '../components/Logo.jsx';
import { isInArea, shiftToMap } from '../map/shift.js';

const SEND_EVERY_MS = 2000; // also while standing still, so the server knows the phone is there
const LINK_ENDED = 410;
const PROBLEMS = {
  1: 'Location is blocked. Allow it for this website in your browser settings, then try again.',
  2: 'Your phone cannot find its location. Try again near a window or outside.',
  3: 'Finding your location took too long. Try again near a window or outside.',
};

/** Opened from an invitation link. Nothing is read or sent before the button is pressed. */
export default function PhonePage({ code }) {
  const [sharing, setSharing] = useState(false);
  const [hidePlace, setHidePlace] = useState(true);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const hide = useRef(true); // the choice at the moment of pressing the button

  useEffect(() => {
    if (!sharing) return undefined;
    let position = null;
    let start = null;
    let sending = false;
    let active = true;

    const watch = navigator.geolocation.watchPosition(
      ({ coords: { latitude, longitude } }) => {
        const real = [latitude, longitude];
        // Outside the simulated area the real place is never sent, whatever was chosen.
        if (!start && (hide.current || !isInArea(real))) start = real;
        position = start ? shiftToMap(real, start) : real;
      },
      ({ code: reason }) => {
        if (reason !== 1 && position) return; // a short gap: keep the last place
        setProblem(PROBLEMS[reason]);
        setSharing(false);
      },
      { enableHighAccuracy: true, timeout: 30_000, maximumAge: 1000 },
    );

    async function send() {
      if (!position || sending) return;
      sending = true;
      try {
        await sendPhonePosition(code, position);
        // The answer can arrive after "Stop": then take the phone off the map again.
        if (!active) await pausePhone(code);
        else {
          setProblem('');
          setStatus(start ? 'You are on the map. Your movement is shown from the middle of the map.' : 'You are on the map, at your real place.');
        }
      } catch (error) {
        if (!active) return;
        setProblem(error.message);
        setStatus('Trying again…');
        if (error.status === LINK_ENDED) setSharing(false);
      } finally {
        sending = false;
      }
    }
    const timer = setInterval(send, SEND_EVERY_MS);

    return () => {
      active = false;
      navigator.geolocation.clearWatch(watch);
      clearInterval(timer);
      setStatus('');
      pausePhone(code).catch(() => {}); // the server also forgets silent phones by itself
    };
  }, [sharing, code]);

  function startSharing() {
    if (!navigator.geolocation) {
      setProblem('This browser cannot share a location.');
      return;
    }
    hide.current = hidePlace;
    setProblem('');
    setStatus('Finding your location…');
    setSharing(true);
  }

  return (
    <main className="centre-page">
      <div className="phone-page">
        <Logo />
        <h1>Show this phone on the live map</h1>
        {problem && <p className="error" role="alert">{problem}</p>}
        {sharing ? (
          <>
            <p role="status">{status}</p>
            <p className="muted">Keep this page open and the screen on. Closing the page also stops sharing.</p>
            <button type="button" onClick={() => setSharing(false)}>Stop sharing</button>
          </>
        ) : (
          <>
            <p>Someone invited you to appear as an ambulance in a simulation of Indiranagar, Bengaluru.</p>
            <ul>
              <li>Logged-in staff of this simulator see your phone move on their map.</li>
              <li>Only your newest position is kept, and it is not saved.</li>
              <li>You can stop at any time. About 30 seconds after the last update you are gone from the map.</li>
            </ul>
            <label className="toggle">
              <input type="checkbox" checked={hidePlace} onChange={(event) => setHidePlace(event.target.checked)} />
              Hide my real place: send only how I move
            </label>
            <button type="button" className="primary" onClick={startSharing}>Share my movement</button>
            <p className="muted">Your browser will ask for permission next. This is a demo, not an emergency service.</p>
          </>
        )}
      </div>
    </main>
  );
}
