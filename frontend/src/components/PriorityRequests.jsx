import { cancelSignalRequest } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { PRIORITY_REASONS, PRIORITY_STATES } from '../labels.js';

const CANCELLABLE = ['ACKNOWLEDGED', 'APPROVED', 'ACTIVE'];

/** What was asked from the signal controller, and what it answered. The newest is first. */
export default function PriorityRequests({ controller, requests, disabled }) {
  const { error, attempt } = useAttempt();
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
            {CANCELLABLE.includes(state) && <span><button type="button" disabled={disabled} onClick={() => attempt(() => cancelSignalRequest(id))}>Cancel request</button></span>}
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
