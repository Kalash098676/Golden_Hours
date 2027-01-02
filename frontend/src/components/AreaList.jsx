import { retryArea } from '../api/rest.js';
import { describeTurnRules } from '../turnRules.js';
import { useAttempt } from '../hooks/useAttempt.js';

const STATES = { PENDING: ['Waiting to be built', 'badge-amber'], BUILDING: ['Building the map', 'badge-amber'], READY: ['Ready', 'badge-green'], FAILED: ['Failed', 'badge-red'] };

/** What an admin should know about a map that is not there yet. */
function describeWait({ status, error, serverRefused, waitsForAdmin, isTaken }) {
  if (status === 'BUILDING') return 'The roads are downloaded and the map is built.';
  if (isTaken) return 'The browser of an administrator is downloading the roads.';
  if (waitsForAdmin) return 'OpenStreetMap did not give the roads to our server. Your browser can download them.';
  return serverRefused ? '' : error;
}

/** For admins: every hospital's own area, and how far its map is. @param {object} maps  from useMaps() */
export default function AreaList({ maps: { areas, load, work, build, waiting } }) {
  const { error, attempt } = useAttempt();
  return (
    <section>
      <p className="muted">Each hospital that registers has its own area with its own map. Choose in the menu which area the other pages show.</p>
      <p><strong>{waiting === 0 ? 'No map is waiting.' : `${waiting} ${waiting === 1 ? 'map is' : 'maps are'} not ready yet.`}</strong>{waiting > 0 && ' If our server cannot download the roads, this browser does it by itself. Keep this site open until it is done.'}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        {areas.map((area) => {
          const { id, name, radiusKm, status, roadCount, signalCount, turnRules, isOutdated, renewError, isTaken } = area;
          return (
            <li key={id}>
              <span className="row-name"><strong>{name}</strong><span className={`badge ${STATES[status][1]}`}>{STATES[status][0]}</span></span>
              <span className="muted">
                {radiusKm && `${radiusKm} km around the hospital. `}
                {status === 'READY' && `${roadCount.toLocaleString()} roads, ${signalCount === 0 ? 'no signals in OpenStreetMap' : `signals at ${signalCount} junctions`}.`}
                {status === 'READY' && describeTurnRules(turnRules)}
                {isOutdated && ` Its map is from an older version. It is built again when no call is open${renewError ? `. The last try failed: ${renewError}` : '.'}`}
                {status !== 'READY' && describeWait(area)}
              </span>
              <span className="buttons">
                {(['PENDING', 'FAILED'].includes(status) || isOutdated) && <button type="button" className="primary" disabled={work.id !== null || isTaken} onClick={() => build(area)}>Build map now</button>}
                {status === 'FAILED' && <button type="button" disabled={isTaken} onClick={() => attempt(() => retryArea(id)).then(load)}>Let the server try again</button>}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
