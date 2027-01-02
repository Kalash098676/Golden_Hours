import { useCallback, useEffect, useState } from 'react';
import { getAreas, retryArea } from '../api/rest.js';
import { describeTurnRules } from '../turnRules.js';
import { useAttempt } from '../hooks/useAttempt.js';

const STATES = { PENDING: ['Waiting to be built', 'badge-amber'], BUILDING: ['Building the map', 'badge-amber'], READY: ['Ready', 'badge-green'], FAILED: ['Failed', 'badge-red'] };
const CHECK_MS = 5000;

/** For admins: every hospital's own area, and how far its map is. */
export default function AreaList() {
  const [areas, setAreas] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setAreas(await getAreas())), [attempt]);
  useEffect(() => {
    load();
    const timer = setInterval(load, CHECK_MS);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <section>
      <p className="muted">Each hospital that registers has its own area with its own map. Choose in the menu which area the other pages show.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        {(areas ?? []).map(({ id, name, radiusKm, status, error: reason, roadCount, signalCount, turnRules, isOutdated, renewError }) => (
          <li key={id}>
            <span className="row-name"><strong>{name}</strong><span className={`badge ${STATES[status][1]}`}>{STATES[status][0]}</span></span>
            <span className="muted">
              {radiusKm && `${radiusKm} km around the hospital. `}
              {status === 'READY' && `${roadCount.toLocaleString()} roads, ${signalCount === 0 ? 'no signals in OpenStreetMap' : `signals at ${signalCount} junctions`}.`}
              {status === 'READY' && describeTurnRules(turnRules)}
              {isOutdated && ` Its map is from an older version. It is built again when no call is open${renewError ? `. The last try failed: ${renewError}` : '.'}`}
              {status !== 'READY' && reason}
            </span>
            {status === 'FAILED' && <button type="button" onClick={() => attempt(() => retryArea(id)).then(load)}>Build again</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
