import CallActions from './CallActions.jsx';
import EmptyState from './EmptyState.jsx';
import TripSteps from './TripSteps.jsx';
import { describeAssessment, formatDuration, SEVERITIES, STATUSES, TYPES } from '../labels.js';

/** Which ambulance, how long and how far. The numbers come from the simulation. */
function Trip({ ambulance }) {
  if (!ambulance) return null;
  const { code, etaSeconds, metersLeft } = ambulance;
  return (
    <dl className="call-trip">
      <div><dt>Ambulance</dt><dd>{code}</dd></div>
      {etaSeconds != null && <div><dt>Arrives in</dt><dd>{formatDuration(etaSeconds)}</dd></div>}
      {etaSeconds != null && metersLeft != null && <div><dt>Distance</dt><dd>{(metersLeft / 1000).toFixed(1)} km</dd></div>}
    </dl>
  );
}

/** @param {object} calls  what a dispatcher can do with a call, see CallActions.jsx */
export default function EmergencyList({ calls, emergencies, finished, ambulances, onShow, onAdd, onAddRandom, disabled, onRoutes }) {
  const ambulanceOf = (id) => ambulances.find((ambulance) => ambulance.id === id);
  const urgentFirst = [...emergencies].sort((a, b) => a.severity - b.severity);

  return (
    <section>
      <h2>Emergencies</h2>
      {emergencies.length === 0 && <EmptyState icon="check" title="No open emergencies">Click the map to add one, or start with a random one.</EmptyState>}
      <ul className="cards">
        {urgentFirst.map(({ id, type, severity, status, ambulanceId, hospitalName, reroutes, severityLog, position }) => (
          <li key={id} className={`call severity-${severity}`}>
            <span className="card-title">
              <strong>{TYPES[type]}</strong>
              <span className={`severity severity-${severity}`}>{SEVERITIES[severity]}</span>
            </span>
            {ambulanceId ? <TripSteps status={status} /> : <span className="badge badge-amber">{STATUSES[status]}</span>}
            {ambulanceId && <Trip ambulance={ambulanceOf(ambulanceId)} />}
            {severityLog.length > 0 && <span className="muted">{describeAssessment(severityLog.at(-1))}</span>}
            {reroutes.length > 0 && (
              <span className="muted">
                Rerouted {reroutes.length === 1 ? 'once' : `${reroutes.length} times`}, last change saved about{' '}
                {formatDuration(reroutes.at(-1).savedSeconds)}
              </span>
            )}
            <span className="call-place">
              {ambulanceId && <span className="muted">{hospitalName ?? 'Waiting for a suitable hospital bed'}</span>}
              <button type="button" className="link" onClick={() => onShow(position)}>Show on map</button>
            </span>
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
