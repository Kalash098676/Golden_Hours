import { navigationLink } from '../navigation.js';
import { stepOf } from '../stepQueue.js';
import { formatDuration, LIVE_SECONDS, minutesOf } from '../labels.js';
import CallOffer, { CallDispatcher } from './CallOffer.jsx';
import ConditionButtons from './ConditionButtons.jsx';
import TripLights, { TripLegs } from './TripLights.jsx';
import PatientPlace from './PatientPlace.jsx';
import TripSteps from './TripSteps.jsx';

const NO_STEPS = { waiting: [], refused: null };

/**
 * The current trip, most important first: the job, what signals do, and the patient.
 * @param {boolean} stale  there is no connection, so everything that changes by the second is left out
 */
export default function DriverJob({ text, job, ambulance, stale, realOnly = false, steps = NO_STEPS, siren, soundReady, dispatchPhone, trip = null }) {
  const waiting = steps.waiting.filter(({ emergencyId }) => emergencyId === job.id);
  const status = stepOf(job, waiting); // also counts what the server does not know yet
  const withPatient = status === 'ON_SCENE' || status === 'TO_HOSPITAL';
  const isOffer = job.status === 'TO_PATIENT' && job.offer && job.offer.acceptedAt === undefined && waiting.length === 0;
  const confirmed = job.severityLog.length > 0;
  return (
    <>
      {isOffer && <CallOffer key={job.offer.at} text={text} job={job} siren={siren} soundReady={soundReady} stale={stale} dispatchPhone={dispatchPhone} />}
      <ul className="cards">
        <li>
          {stale && <strong>{text.lastKnown}</strong>}
          <span className="card-title">
            <strong>{text.types[job.type]}</strong>
            <span className={`severity severity-${job.severity}`}>{text.severities[job.severity]}</span>
          </span>
          <TripSteps status={status === 'DONE' ? 'TO_HOSPITAL' : status} labels={text.statuses} />
          {(status === 'TO_PATIENT' || status === 'ON_SCENE') && <PatientPlace emergency={{ ...job, ...job.booking }} labels={text.place} describeWalk={text.pinWalk} answerLabels={text.bookingAnswers} />}
          {status === 'TO_PATIENT' && job.placeChanges && <strong role="alert">{text.placeCorrected}</strong>}
          <span className="muted">{job.hospitalName ?? text.waitingForBed}</span>
          {!stale && ambulance?.etaSeconds != null && (
            <span>{realOnly ? text.arrivingEstimate(minutesOf(ambulance.etaSeconds)) : ambulance.atRed ? text.waitingAtRed : text.arriving(formatDuration(ambulance.etaSeconds), ambulance.speedKmh)}</span>
          )}
          {!stale && !realOnly && ambulance && status !== 'DONE' && <TripLegs trip={trip} ambulance={ambulance} status={status} text={text.ways} />}
          {!stale && !realOnly && ambulance?.etaSeconds != null && <span className="muted">{text.sources[ambulance.location === 'GPS' ? (ambulance.gps?.ageSeconds > LIVE_SECONDS ? 'OLD' : 'GPS') : ambulance.location === 'LOST' ? 'OLD' : 'SIMULATOR']} {text.estimated}</span>}
          {!stale && ambulance?.noRoute && ambulance.location === 'GPS' && <strong role="status">{text.noRoute}</strong>}
          {!stale && ambulance?.jamAhead && <strong role="status">{text.jamAhead}</strong>}
        </li>
      </ul>
      {realOnly && (
        <div className="driver-links">
          {status === 'TO_PATIENT' && !isOffer && <a className="button" href={navigationLink(job.pin ?? job.position)} target="_blank" rel="noreferrer">{text.navigate}</a>}
          {status === 'TO_PATIENT' && !isOffer && <p className="muted">{text.navigateInfo}</p>}
          {!isOffer && <CallDispatcher text={text} phone={dispatchPhone} />}
        </div>
      )}
      {!stale && ambulance?.priority && (
        <div className={`priority priority-${ambulance.priority}`}>
          <h3>{text.signals}: {text.priorities[ambulance.priority][0]}</h3>
          <p>{text.priorities[ambulance.priority][1]}</p>
          <p role="status">{text.signalNow[ambulance.signalNow]}</p>
        </div>
      )}
      {!stale && trip && ambulance && <TripLights trip={trip} lights={ambulance.lights} text={text.tripLights} />}
      {waiting.length > 0 && (stale || Date.now() - waiting[0].pressedAt > 3000) && <p className="notice" role="status">{text.queued(waiting.length)}</p>}
      {steps.refused && <p className="notice" role="alert">{text.queueRefused} <span lang="en">{steps.refused}</span></p>}
      {!isOffer && status !== 'DONE' && (ambulance?.location === 'GPS' || ambulance?.location === 'LOST') && (
        <>
          <button type="button" className="primary found-button" onClick={() => steps.add({ emergencyId: job.id, step: status })}>{text.finishStep[status]}</button>
          <p className="muted">{text.finishStepInfo}</p>
        </>
      )}
      {withPatient && (
        <>
          <h3>{text.condition}</h3>
          <p role="status">{confirmed ? text.confirmed : text.confirm}</p>
          <ConditionButtons key={job.id} text={text} current={job.severity} confirmed={confirmed}
            onChoose={async (severity, reason) => { await steps.add({ emergencyId: job.id, severity, reason }); }} />
        </>
      )}
    </>
  );
}
