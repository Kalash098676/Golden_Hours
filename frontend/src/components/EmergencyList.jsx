import CallActions from './CallActions.jsx';
import CloseTrip from './CloseTrip.jsx';
import EmptyState from './EmptyState.jsx';
import HiddenPlace from './HiddenPlace.jsx';
import HospitalChoice from './HospitalChoice.jsx';
import OfferState from './OfferState.jsx';
import PatientPlace from './PatientPlace.jsx';
import ShadowCall from './ShadowCall.jsx';
import TripSteps from './TripSteps.jsx';
import { equipmentDoubt } from '../../../backend/src/core/suitability.js';
import { CLOSE_OUTCOMES, CLOSE_REASONS, describeAssessment, describeWalk, DOUBTS, formatDuration, formatEstimate, PLACE_LABELS, SEVERITIES, STATUSES, TYPES } from '../labels.js';

/** A critical patient and an ambulance that may not have what is needed. People decide, the program only says it. */
function EquipmentWarning({ severity, ambulance }) {
  const doubt = ambulance && equipmentDoubt(severity, ambulance.level);
  return doubt ? <p className="notice" role={doubt === 'BASIC' ? 'alert' : undefined}>Critical patient, and {ambulance.code}: {DOUBTS[doubt]}. Check if this ambulance is right.</p> : null;
}

/** Which ambulance, how long and how far. The numbers come from the simulation, or are estimates for a real one. */
function Trip({ ambulance, realOnly }) {
  if (!ambulance) return null;
  const { code, etaSeconds, metersLeft, noRoute } = ambulance;
  return (
    <dl className="call-trip">
      <div><dt>Ambulance</dt><dd>{code}</dd></div>
      {etaSeconds != null && <div><dt>{realOnly ? 'Estimate' : 'Arrives in'}</dt><dd>{realOnly ? formatEstimate(etaSeconds) : formatDuration(etaSeconds)}</dd></div>}
      {noRoute && <div><dt>Arrives in</dt><dd>No route available</dd></div>}
      {etaSeconds != null && metersLeft != null && <div><dt>Distance</dt><dd>{(metersLeft / 1000).toFixed(1)} km</dd></div>}
    </dl>
  );
}

/** @param {object} calls  what a dispatcher can do with a call, see CallActions.jsx */
export default function EmergencyList({ calls, emergencies, finished, interrupted = [], realOnly = false, shadow = false, ambulances, onShow, onAdd, onAddRandom, disabled, onRoutes, onCorrect }) {
  const ambulanceOf = (id) => ambulances.find((ambulance) => ambulance.id === id);
  const urgentFirst = [...emergencies].sort((a, b) => a.severity - b.severity);

  return (
    <section>
      <h2>Emergencies</h2>
      {emergencies.length === 0 && <EmptyState icon="check" title="No open emergencies">{realOnly ? 'Click the map to add one.' : 'Click the map to add one, or start with a random one.'}</EmptyState>}
      <ul className="cards">
        {urgentFirst.map(({ id, type, severity, status, ambulanceId, hospitalName, reroutes, severityLog, position, pin, pinMeters, place, problems, hospitalId, hospitalAnswer, bedUnconfirmed, refusals, noOwnAmbulance, hasPatientPlace, booked, decision, suggestion, offer, declined, askPerson, noRoute }) => (
          <li key={id} className={`call severity-${severity}`}>
            <span className="card-title">
              <strong>{TYPES[type]}</strong>
              <span className={`severity severity-${severity}`}>{SEVERITIES[severity]}</span>
            </span>
            {ambulanceId ? <TripSteps status={status} /> : <span className="badge badge-amber">{shadow ? 'Ambulance not recorded yet' : STATUSES[status]}</span>}
            {ambulanceId && <Trip ambulance={ambulanceOf(ambulanceId)} realOnly={realOnly} />}
            {realOnly && <EquipmentWarning severity={severity} ambulance={ambulanceOf(ambulanceId)} />}
            <PatientPlace emergency={{ place, pinMeters }} labels={PLACE_LABELS} describeWalk={describeWalk} />
            {booked && <span className="muted">Requested on the booking page</span>}
            {hasPatientPlace && <HiddenPlace id={id} booked={booked} onLook={calls.getPatientPlace} onShow={onShow} disabled={disabled} />}
            {!shadow && <OfferState emergency={{ id, status, offer, declined, askPerson }} codeOf={(ambulance) => ambulanceOf(ambulance)?.code ?? 'An ambulance'} calls={calls} disabled={disabled} />}
            {problems?.length > 0 && <p className="notice" role="alert">The system cannot go on with this call by itself. Call the crew, and choose the ambulance yourself or close the call.</p>}
            {noOwnAmbulance && <p className="notice" role="alert">No ambulance of the right hospital is free. Choose another one yourself.</p>}
            {noRoute && status === 'WAITING' && <p className="notice" role="alert">No free ambulance has a road to this place that it may use. Correct the place, or help in another way.</p>}
            {severityLog.length > 0 && <span className="muted">{describeAssessment(severityLog.at(-1))}</span>}
            {!realOnly && reroutes.length > 0 && (
              <span className="muted">
                Rerouted {reroutes.length === 1 ? 'once' : `${reroutes.length} times`}, last change saved about{' '}
                {formatDuration(reroutes.at(-1).savedSeconds)}
              </span>
            )}
            {shadow && <ShadowCall calls={calls} emergency={{ id, ambulanceId, hospitalId, hospitalName, status, decision, suggestion }} disabled={disabled} />}
            {!shadow && ambulanceId && <HospitalChoice calls={calls} emergency={{ id, hospitalId, hospitalName, hospitalAnswer, bedUnconfirmed, refusals }} disabled={disabled} realOnly={realOnly} />}
            <span className="call-place">
              <button type="button" className="link" onClick={() => onShow(pin ?? position)}>Show on map</button>
            </span>
            {calls.close && <CloseTrip onClose={(outcome, reason) => calls.close(id, outcome, reason)} status={status} lost={ambulanceOf(ambulanceId)?.location === 'LOST'} hospital={hospitalName} disabled={disabled} realOnly={realOnly} />}
            {status !== 'ON_SCENE' && !(shadow && status === 'TO_HOSPITAL') && <CallActions shadow={shadow} key={status} calls={calls} emergency={{ id, ambulanceId, status }} disabled={disabled} onRoutes={onRoutes} onCorrect={onCorrect} realOnly={realOnly} />}
          </li>
        ))}
      </ul>
      <div className="buttons spaced">
        {!realOnly && <button type="button" className={emergencies.length === 0 ? 'primary' : undefined} onClick={onAddRandom} disabled={disabled || !onAddRandom}>Random emergency</button>}
        <button type="button" onClick={onAdd} disabled={disabled}>Add at map centre</button>
      </div>

      {interrupted.length > 0 && (
        <>
          <h2>Ended without confirmation</h2>
          <p className="notice">The system does not know how these calls ended. Check that each patient was helped.</p>
          <ul className="cards">
            {interrupted.map(({ id, type, severity, closed, position, hasPatientPlace }) => (
              <li key={id}>
                <strong>{TYPES[type]}, {SEVERITIES[severity].toLowerCase()}</strong>
                <span className="muted">{closed ? `Closed by ${closed.by}: ${CLOSE_OUTCOMES[closed.outcome]}${closed.reason ? `. ${CLOSE_REASONS[closed.reason]}` : ''}` : 'Stopped when the server restarted'}</span>
                {position && <button type="button" className="link" onClick={() => onShow(position)}>Show on map</button>}
                {hasPatientPlace && <HiddenPlace id={id} onLook={calls.getPatientPlace} onErase={calls.erasePatientPlace} onShow={onShow} />}
              </li>
            ))}
          </ul>
        </>
      )}

      {finished.length > 0 && (
        <>
          <h2>Recently completed</h2>
          <ul className="cards">
            {finished.map(({ id, type, times, secondsAtRed, finishedBySimulator, realTime, timesEstimated, hasPatientPlace }) => (finishedBySimulator ? (
              <li key={id}>
                <strong>{TYPES[type]}</strong>
                <span className="muted">Finished by the simulator, because the phone had no location. Not a real arrival.</span>
              </li>
            ) : (
              <li key={id}>
                <strong>{TYPES[type]}</strong>
                <span className="muted">
                  Reached in {formatDuration(times.atPatient - times.created)}, total{' '}
                  {formatDuration(times.atHospital - times.created)}
                </span>
                {hasPatientPlace && <HiddenPlace id={id} onLook={calls.getPatientPlace} onErase={calls.erasePatientPlace} onShow={onShow} />}
                {timesEstimated && <span className="muted">These times are not exact.</span>}
                {secondsAtRed !== undefined && !realTime && (
                  <span className="muted">Waited at red for {formatDuration(secondsAtRed)}</span>
                )}
              </li>
            )))}
          </ul>
        </>
      )}
    </section>
  );
}
