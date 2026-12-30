import CallActions from './CallActions.jsx';
import TripSteps from './TripSteps.jsx';
import { describeAssessment, formatDuration, SEVERITIES, STATUSES, TYPES } from '../labels.js';

/** @param {object} calls  what a dispatcher can do with a call, see CallActions.jsx */
export default function EmergencyList({ calls, emergencies, finished, ambulances, onShow, onAdd, onAddRandom, disabled, onRoutes }) {
  const codeOf = (id) => ambulances.find((ambulance) => ambulance.id === id)?.code;

  return (
    <section>
      <h2>Emergencies</h2>
      {emergencies.length === 0 && <p className="muted">None open. Click the map to add one, or start with a random one.</p>}
      <ul className="cards">
        {emergencies.map(({ id, type, severity, status, ambulanceId, hospitalName, reroutes, severityLog, position }) => (
          <li key={id}>
            <span className="card-title">
              <strong>{TYPES[type]}</strong>
              <span className={`severity severity-${severity}`}>{SEVERITIES[severity]}</span>
            </span>
            {ambulanceId ? <TripSteps status={status} /> : <span>{STATUSES[status]}</span>}
            {ambulanceId && (
              <span className="muted">{codeOf(ambulanceId)}, {hospitalName ?? 'waiting for a suitable hospital bed'}</span>
            )}
            {severityLog.length > 0 && <span className="muted">{describeAssessment(severityLog.at(-1))}</span>}
            {reroutes.length > 0 && (
              <span className="muted">
                Rerouted {reroutes.length === 1 ? 'once' : `${reroutes.length} times`}, last change saved about{' '}
                {formatDuration(reroutes.at(-1).savedSeconds)}
              </span>
            )}
            <button type="button" className="link" onClick={() => onShow(position)}>Show on map</button>
            {status !== 'ON_SCENE' && <CallActions key={status} calls={calls} emergency={{ id, ambulanceId, status }} disabled={disabled} onRoutes={onRoutes} />}
          </li>
        ))}
      </ul>
      <div className="buttons spaced">
        <button type="button" className={emergencies.length === 0 ? 'primary' : undefined} onClick={onAddRandom} disabled={disabled || !onAddRandom}>Random emergency</button>
        <button type="button" onClick={onAdd} disabled={disabled}>Add at map centre</button>
      </div>

      {finished.length > 0 && (
        <>
          <h2>Recently completed</h2>
          <ul className="cards">
            {finished.map(({ id, type, times, secondsAtRed }) => (
              <li key={id}>
                <strong>{TYPES[type]}</strong>
                <span className="muted">
                  Reached in {formatDuration(times.atPatient - times.created)}, total{' '}
                  {formatDuration(times.atHospital - times.created)}
                </span>
                {secondsAtRed !== undefined && (
                  <span className="muted">Waited at red for {formatDuration(secondsAtRed)}</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
