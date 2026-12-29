import { formatDuration, STATUSES } from '../labels.js';

/** Click an ambulance to keep the map on it, and again to stop. */
export default function FleetList({ ambulances, followed, onFollow }) {
  const free = ambulances.filter(({ status }) => status === 'AVAILABLE').length;
  return (
    <section>
      <h2>Ambulances <span className="muted">{free} of {ambulances.length} free</span></h2>
      <ul className="fleet">
        {ambulances.map(({ id, code, status, etaSeconds, atRed }) => (
          <li key={id} className={status === 'AVAILABLE' ? undefined : 'busy'}>
            <button type="button" onClick={() => onFollow(id)} aria-pressed={id === followed} title="Keep the map on this ambulance">
              <strong>{code}</strong>
              <span>{atRed ? 'Waiting at red' : (status === 'AVAILABLE' && etaSeconds != null && 'Free, moving') || STATUSES[status]}</span>
              <span className="muted">{etaSeconds == null ? '' : formatDuration(etaSeconds)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
