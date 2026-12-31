import { formatDuration, formatEstimate } from '../labels.js';
import AmbulanceBadge from './AmbulanceBadge.jsx';

/** Click an ambulance to keep the map on it, and again to stop. */
export default function FleetList({ ambulances, followed, onFollow, realOnly = false }) {
  const free = ambulances.filter((ambulance) => ambulance.free).length;
  return (
    <section>
      <h2>Ambulances <span className="muted">{free} of {ambulances.length} free</span></h2>
      <ul className="fleet">
        {ambulances.map(({ id, code, status, etaSeconds, ...rest }) => (
          <li key={id} className={status === 'AVAILABLE' ? undefined : 'busy'}>
            <button type="button" onClick={() => onFollow(id)} aria-pressed={id === followed} title="Keep the map on this ambulance">
              <strong>{code}</strong>
              <AmbulanceBadge ambulance={{ status, etaSeconds, ...rest }} />
              <span className="muted">{etaSeconds == null ? '' : realOnly ? formatEstimate(etaSeconds) : formatDuration(etaSeconds)}</span>
            </button>
          </li>
        ))}
      </ul>
      {realOnly && <p className="muted">Times are estimates.</p>}
    </section>
  );
}
