import { useEffect, useState } from 'react';
import { getTrackers, setAmbulanceLevel } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { LEVELS } from '../labels.js';

/** For an admin: basic or advanced life support in each ambulance. Only with real ambulances. */
export default function VehicleLevels({ ambulances, onChange }) {
  const [realOnly, setRealOnly] = useState(false);
  const { error, attempt } = useAttempt();
  useEffect(() => { getTrackers().then((data) => setRealOnly(data.realOnly), () => {}); }, []);
  if (!realOnly) return null;
  const save = (id, level) => attempt(async () => { await setAmbulanceLevel(id, level || null); await onChange(); });
  return (
    <section className="trackers">
      <h2>Equipment in vehicles</h2>
      <p className="muted">GoldenHour shows this and warns when a critical patient gets another vehicle than one with advanced life support. It never chooses by it: that rule has to come from a doctor.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        {ambulances.map(({ id, code, level }) => (
          <li key={id}>
            <span className="row-name"><strong>{code}</strong></span>
            <label>Equipment
              <select value={level ?? ''} onChange={({ target }) => save(id, target.value)}>
                <option value="">Not known</option>
                {Object.entries(LEVELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
