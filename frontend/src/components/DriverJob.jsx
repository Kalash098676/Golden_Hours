import { finishStep, setCondition } from '../api/rest.js';
import { formatDuration, minutesOf } from '../labels.js';
import { useAttempt } from '../hooks/useAttempt.js';
import ConditionButtons from './ConditionButtons.jsx';
import PatientPlace from './PatientPlace.jsx';
import TripSteps from './TripSteps.jsx';

/**
 * The current trip, most important first: the job, what signals do, and the patient.
 * @param {boolean} stale  there is no connection, so everything that changes by the second is left out
 */
export default function DriverJob({ text, job, ambulance, stale, realOnly = false }) {
  const withPatient = job.status === 'ON_SCENE' || job.status === 'TO_HOSPITAL';
  const confirmed = job.severityLog.length > 0;
  const { error, attempt } = useAttempt();
  return (
    <>
      <ul className="cards">
        <li>
          {stale && <strong>{text.lastKnown}</strong>}
          <span className="card-title">
            <strong>{text.types[job.type]}</strong>
            <span className={`severity severity-${job.severity}`}>{text.severities[job.severity]}</span>
          </span>
          <TripSteps status={job.status} labels={text.statuses} />
          {job.status !== 'TO_HOSPITAL' && <PatientPlace emergency={job} labels={text.place} describeWalk={text.pinWalk} />}
          <span className="muted">{job.hospitalName ?? text.waitingForBed}</span>
          {!stale && ambulance?.etaSeconds != null && (
            <span>{realOnly ? text.arrivingEstimate(minutesOf(ambulance.etaSeconds)) : ambulance.atRed ? text.waitingAtRed : text.arriving(formatDuration(ambulance.etaSeconds), ambulance.speedKmh)}</span>
          )}
          {!stale && ambulance?.noRoute && ambulance.location === 'GPS' && <strong role="status">{text.noRoute}</strong>}
          {!stale && ambulance?.jamAhead && <strong role="status">{text.jamAhead}</strong>}
        </li>
      </ul>
      {!stale && ambulance?.priority && (
        <div className={`priority priority-${ambulance.priority}`}>
          <h3>{text.signals}: {text.priorities[ambulance.priority][0]}</h3>
          <p>{text.priorities[ambulance.priority][1]}</p>
          <p role="status">{text.signalNow[ambulance.signalNow]}</p>
        </div>
      )}
      {!stale && (ambulance?.location === 'GPS' || ambulance?.location === 'LOST') && (
        <>
          <button type="button" className="primary found-button" onClick={() => attempt(() => finishStep(job.status))}>{text.finishStep[job.status]}</button>
          <p className="muted">{text.finishStepInfo}</p>
          {error && <p className="error" role="alert">{text.notSaved} <span lang="en">{error}</span></p>}
        </>
      )}
      {withPatient && (
        <>
          <h3>{text.condition}</h3>
          <p role="status">{confirmed ? text.confirmed : text.confirm}</p>
          <ConditionButtons key={job.id} text={text} current={job.severity} confirmed={confirmed}
            onChoose={(severity, reason) => setCondition({ emergencyId: job.id, severity, reason })} />
        </>
      )}
    </>
  );
}
