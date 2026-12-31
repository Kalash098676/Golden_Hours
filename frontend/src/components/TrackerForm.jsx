import { useCallback, useEffect, useState } from 'react';
import { getTrackers, pairTracker } from '../api/rest.js';
import { describeTracker } from '../trackerText.js';
import { useAttempt } from '../hooks/useAttempt.js';
import RemoveButton from './RemoveButton.jsx';

const EVERY_MS = 10_000;

/** For an admin: which GPS tracker sits in which ambulance, and if places arrive. Only with real ambulances. */
export default function TrackerForm({ ambulances, onChange }) {
  const [data, setData] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setData(await getTrackers())), [attempt]);
  useEffect(() => {
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data?.enabled) return error ? <p className="error" role="alert">{error}</p> : null;
  const pair = (id, trackerId) => attempt(async () => { await pairTracker(id, trackerId); setData(await getTrackers()); await onChange(); });
  const waiting = data.trackers.filter(({ ambulanceId }) => !ambulanceId);
  return (
    <section className="trackers">
      <h2>GPS trackers in vehicles</h2>
      <p className="muted">
        {waiting.length === 0 ? 'No unknown tracker has sent a place.' : `Heard, but in no ambulance yet: ${waiting.map(({ trackerId }) => trackerId).join(', ')}`}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        {ambulances.map(({ id, code }) => {
          const tracker = data.trackers.find(({ ambulanceId }) => ambulanceId === id);
          return (
            <li key={id}>
              <span className="row-name"><strong>{code}</strong>{tracker && <span className="muted">{tracker.trackerId}: {describeTracker(tracker)}</span>}</span>
              {tracker ? <span className="buttons"><RemoveButton label="Take tracker away" onConfirm={() => pair(id, null)} /></span> : (
                <form onSubmit={(event) => { event.preventDefault(); pair(id, new FormData(event.currentTarget).get('tracker').trim()); }}>
                  <label>Number of the tracker (IMEI)<input name="tracker" list="heard-trackers" minLength="4" maxLength="40" pattern="[A-Za-z0-9\-]+" required /></label>
                  <button type="submit">Use for {code}</button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <datalist id="heard-trackers">{waiting.map(({ trackerId }) => <option key={trackerId} value={trackerId} />)}</datalist>
    </section>
  );
}
