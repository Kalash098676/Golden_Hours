import { formatDuration, STATUSES } from '../labels.js';

export default function FleetList({ ambulances, onSelect }) {
  return (
    <section>
      <h2>Ambulances</h2>
      <ul className="fleet">
        {ambulances.map(({ id, code, status, etaSeconds, atRed }) => (
          <li key={id}>
            <button type="button" onClick={() => onSelect(id)} aria-label={`Show ${code} on the map, ${STATUSES[status]}`}>
              <strong>{code}</strong>
              <span>{atRed ? 'Waiting at red' : STATUSES[status]}</span>
              <span className="muted">{etaSeconds === null ? '' : `ETA ${formatDuration(etaSeconds)}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
