import { SEVERITIES, STATUSES, TYPES } from '../labels.js';

/** Open calls close to a new one. The dispatcher decides if it is the same patient. */
export default function NearbyCalls({ calls }) {
  return (
    <div className="notice wide" role="alert">
      <p>There is already a call near this place. Is it the same patient? Then press Cancel.</p>
      <ul>
        {calls.map(({ id, type, severity, status, meters, secondsAgo }) => (
          <li key={id}>
            {TYPES[type]}, {SEVERITIES[severity].toLowerCase()}, {meters} m away, {Math.round(secondsAgo / 60)} min ago. {STATUSES[status]}
          </li>
        ))}
      </ul>
    </div>
  );
}
