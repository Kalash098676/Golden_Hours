import { formatDuration, STATUSES } from '../labels.js';

const describe = ({ status, etaSeconds, atRed, duty, location, free }) => {
  if (location === 'LOST') return status === 'AVAILABLE' ? 'No location' : `${STATUSES[status]}, no location`;
  if (atRed) return 'Waiting at red';
  if (status !== 'AVAILABLE') return STATUSES[status];
  if (!free) return duty === 'OFF' ? 'Off duty' : 'No location';
  return etaSeconds != null ? 'Free, moving' : STATUSES.AVAILABLE;
};

/** Click an ambulance to keep the map on it, and again to stop. */
export default function FleetList({ ambulances, followed, onFollow }) {
  const free = ambulances.filter((ambulance) => ambulance.free).length;
  return (
    <section>
      <h2>Ambulances <span className="muted">{free} of {ambulances.length} free</span></h2>
      <ul className="fleet">
        {ambulances.map(({ id, code, status, etaSeconds, ...rest }) => (
          <li key={id} className={status === 'AVAILABLE' ? undefined : 'busy'}>
            <button type="button" onClick={() => onFollow(id)} aria-pressed={id === followed} title="Keep the map on this ambulance">
              <strong>{code}</strong>
              <span>{describe({ status, etaSeconds, ...rest })}</span>
              <span className="muted">{etaSeconds == null ? '' : formatDuration(etaSeconds)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
