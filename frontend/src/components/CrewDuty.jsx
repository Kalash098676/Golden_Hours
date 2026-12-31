import { useCallback, useEffect, useState } from 'react';
import { getAmbulances, setAmbulanceDuty } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';

/** Ambulances with a GPS tracker have no driver who is logged in. So the dispatcher says which ones have a crew. */
export default function CrewDuty({ disabled }) {
  const [ambulances, setAmbulances] = useState([]);
  const { error, attempt } = useAttempt();
  const load = useCallback(async () => setAmbulances((await getAmbulances()).filter(({ trackerId }) => trackerId)), []);
  useEffect(() => { attempt(load); }, [attempt, load]);
  if (ambulances.length === 0) return null;
  return (
    <section>
      <h2>Crews on duty</h2>
      <p className="muted">These ambulances have a GPS tracker. Only those with a crew on duty are suggested.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {ambulances.map(({ id, code, duty }) => (
        <label key={id} className="check">
          <input type="checkbox" checked={duty === 'ON'} disabled={disabled} onChange={({ target }) => attempt(async () => { await setAmbulanceDuty(id, target.checked); await load(); })} />
          {code}
        </label>
      ))}
    </section>
  );
}
