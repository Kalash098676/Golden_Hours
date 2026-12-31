import { PRIORITY_REASONS, PRIORITY_STATES } from '../labels.js';

/** What was asked from the signal controller, and what it answered. The newest is first. */
export default function PriorityRequests({ controller, requests }) {
  return (
    <>
      <h3>Requests to signals {controller === 'SIMULATED' && <span className="badge">SIMULATION MODE</span>}</h3>
      <p className="muted">
        {controller === 'SIMULATED' ? 'A made-up controller answers for the made-up lights on this map. No real traffic light is asked or changed.' : 'No signal controller is connected. Nothing is asked.'}
      </p>
      {controller && requests.length === 0 && <p className="muted">None yet. They appear when an ambulance with an urgent patient comes close to a signal.</p>}
      <ul className="cards">
        {requests.slice(0, 6).map(({ id, code, junctionName, state, reason, steps }) => (
          <li key={id}>
            <span className={`badge ${PRIORITY_STATES[state][1]}`}>{PRIORITY_STATES[state][0]}</span>
            <strong>{code}, {junctionName}</strong>
            {reason && <span>{PRIORITY_REASONS[reason] ?? reason}</span>}
            <span className="muted">Asked at {new Date(steps[0].at).toLocaleTimeString('en-IN')}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
