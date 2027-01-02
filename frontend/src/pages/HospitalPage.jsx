import { useCallback, useEffect, useRef, useState } from 'react';
import {
  addDriver, addOwnAmbulance, answerPatient, choosePlan, reportBeds, getHospitalAccount, getOwnHospital, getPlaces, resetDriverPassword, setDriverDisabled,
} from '../api/rest.js';
import AmbulanceBadge from '../components/AmbulanceBadge.jsx';
import BookingLink from '../components/BookingLink.jsx';
import HospitalMap from '../components/HospitalMap.jsx';
import BedReport from '../components/BedReport.jsx';
import EmptyState from '../components/EmptyState.jsx';
import { PlaceField } from '../components/HospitalFields.jsx';
import NewPassword from '../components/NewPassword.jsx';
import PageHead from '../components/PageHead.jsx';
import PatientAnswer from '../components/PatientAnswer.jsx';
import RemoveButton from '../components/RemoveButton.jsx';
import { createChime, criticalIds, updateAlerts } from '../criticalAlert.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { describeChange, describeCritical, formatDuration, formatEstimate, SEVERITIES, STATUSES, TYPES } from '../labels.js';

const LIVE_EVERY_MS = 3000;
const ACCOUNT_EVERY_MS = 20_000; // the severity log

const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const time = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const Severity = ({ level }) => <span className={`severity severity-${level}`}>{SEVERITIES[level]}</span>;

function Plan({ plan, plans, count, onChoose }) {
  const { name, ambulances } = plans[plan.key];
  return (
    <section>
      <h2>Plan <span className="tag">demo, no payment</span></h2>
      <p>
        <strong>{name}</strong>: {count} of {ambulances} ambulances. {plan.expired ? `Expired on ${day(plan.endsAt)}.` : `Runs until ${day(plan.endsAt)}.`}
      </p>
      {plan.expired && <p className="notice">You cannot add ambulances until you choose a plan. Trips and driver logins keep working.</p>}
      <ul className="plans">
        {Object.entries(plans).map(([key, option]) => (
          <li key={key} className={key === plan.key ? 'chosen' : undefined}>
            <strong>{option.name}</strong>
            <span>Up to {option.ambulances} ambulances</span>
            <span className="muted">{option.days} days</span>
            {key === 'trial'
              ? <span className="muted">For new hospitals</span>
              : <button type="button" onClick={() => onChoose(key)}>{key === plan.key ? 'Start again' : `Choose ${option.name}`}</button>}
          </li>
        ))}
      </ul>
      <p className="muted">These plans only show how such a service could work. Nothing is sold, and nobody is charged.</p>
    </section>
  );
}

/** What a hospital sees. The server sends only its own data. */
export default function HospitalPage() {
  const [live, setLive] = useState(null);
  const [account, setAccount] = useState(null);
  const [places, setPlaces] = useState([]);
  const [liveError, setLiveError] = useState('');
  const [login, setLogin] = useState(null); // a password that was just made
  const [done, setDone] = useState('');
  const [alerts, setAlerts] = useState([]); // ids of new critical patients
  const shown = useRef({ critical: null, alerts: [] }); // the same for the next update, which arrives outside of a render
  const chime = useRef(null);
  const [sound, setSound] = useState(false);
  const { error, attempt } = useAttempt();

  const showAlerts = useCallback((next) => {
    shown.current.alerts = next;
    setAlerts(next);
  }, []);
  const loadLive = useCallback(() => getOwnHospital().then(
    (next) => {
      setLive(next);
      setLiveError('');
      const critical = criticalIds(next.incoming);
      const update = updateAlerts(shown.current.critical, shown.current.alerts, critical);
      shown.current.critical = critical;
      showAlerts(update.alerts);
      if (update.isNew) chime.current?.play();
    },
    (failure) => setLiveError(failure.message),
  ), [showAlerts]);
  useEffect(() => () => chime.current?.close(), []);

  function toggleSound() {
    chime.current?.close();
    chime.current = sound ? null : createChime();
    chime.current?.play(); // so that everyone knows what to listen for
    setSound(Boolean(chime.current));
  }
  const loadAccount = useCallback(async () => setAccount(await getHospitalAccount()), []);

  useEffect(() => {
    loadLive();
    const timer = setInterval(loadLive, LIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [loadLive]);
  useEffect(() => {
    attempt(loadAccount);
    getPlaces().then(setPlaces, () => {});
    const timer = setInterval(() => loadAccount().catch(() => {}), ACCOUNT_EVERY_MS);
    return () => clearInterval(timer);
  }, [attempt, loadAccount]);

  /** Sends a change and shows what was saved. */
  async function change(message, request) {
    setDone('');
    const answer = await attempt(async () => {
      const result = await request();
      await Promise.all([loadLive(), loadAccount()]);
      return result;
    });
    if (answer) setDone(message);
    return answer;
  }
  async function makeLogin(request) {
    setLogin(null);
    const answer = await change('', request);
    if (answer) setLogin(answer);
  }

  if (!live || !account) {
    const problem = liveError || error;
    return <main className="page">{problem ? <p className="error" role="alert">{problem}</p> : <p className="muted" role="status">Loading…</p>}</main>;
  }
  const { name, freeBeds, totalBeds, ambulances, incoming, realOnly = false, shadow = false } = live;
  const { plan, plans, drivers, severityLog, countedDays, arrived = [] } = account; // an older server sends no arrivals
  const onDuty = ambulances.filter(({ duty }) => duty === 'ON').length;
  const newCritical = incoming.filter(({ id }) => alerts.includes(id));
  const full = plan.expired || ambulances.length >= plans[plan.key].ambulances;

  return (
    <main className="page">
      <PageHead title={name}>Patients on their way, your ambulances and your drivers. {realOnly ? 'This is a test system, and times are estimates.' : 'This is a simulation. No real patients, beds or signals are involved.'}</PageHead>
      {(error || liveError) && <p className="error" role="alert">{error || liveError}</p>}
      <p className="saved" role="status">{done}</p>

      <div role="alert">
        {newCritical.length > 0 && (
          <div className="critical-alert">
            <div>
              <strong>{newCritical.length === 1 ? 'New critical patient' : `${newCritical.length} new critical patients`}</strong>
              {newCritical.map(({ id, type, ambulance }) => <p key={id}>{TYPES[type]}, on the way{ambulance && ` with ${ambulance}`}</p>)}
            </div>
            <button type="button" onClick={() => showAlerts([])}>Seen</button>
          </div>
        )}
      </div>

      <dl className="facts">
        <div><dt>Free beds</dt><dd>{freeBeds ?? 'Unknown'} <span>of {totalBeds}</span></dd></div>
        <div><dt>Patients on the way</dt><dd>{incoming.length}</dd></div>
        <div><dt>Ambulances on duty</dt><dd>{onDuty} <span>of {ambulances.length}</span></dd></div>
      </dl>

      {realOnly && <BedReport beds={live} onReport={(free, icu) => change('Free beds reported.', () => reportBeds(free, icu))} />}

      <section>
        <h2>Incoming patients</h2>
        {globalThis.AudioContext && (
          <label className="toggle">
            <input type="checkbox" checked={sound} onChange={toggleSound} />Play a sound for a new critical patient (until you close or reload this page)
          </label>
        )}
        {incoming.length === 0 ? <EmptyState icon="hospital" title={shadow ? 'GoldenHour only watches here.' : 'Nobody is on the way.'}>{shadow ? 'You hear of patients in your usual way.' : 'New patients appear here by themselves.'}</EmptyState> : (
          <div className="table-scroll">
            <table className="text-table">
              <thead><tr><th scope="col">Type</th><th scope="col">Severity</th><th scope="col">Now</th><th scope="col">Ambulance</th><th scope="col">Arrives in about</th>{realOnly && <th scope="col">Can you take this patient?</th>}</tr></thead>
              <tbody>
                {incoming.map(({ id, type, severity, confirmed, status, ambulance, arrivalSeconds, accepted }) => (
                  <tr key={id} className={alerts.includes(id) ? 'new-critical' : undefined}>
                    <th scope="row">{TYPES[type]}</th>
                    <td><Severity level={severity} />{confirmed && <span className="muted">set by the crew</span>}</td>
                    <td>{STATUSES[status]}</td>
                    <td>{ambulance ?? 'Not one of yours'}</td>
                    <td><strong>{arrivalSeconds === null ? 'Unknown' : realOnly ? formatEstimate(arrivalSeconds) : formatDuration(arrivalSeconds)}</strong></td>
                    {realOnly && <td><PatientAnswer accepted={accepted} onAnswer={(accept, reason) => change(accept ? 'Patient accepted.' : 'Patient refused.', () => answerPatient(id, accept, reason))} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">{realOnly ? 'Estimates. The real traffic is not known.' : 'In simulated time, estimated, without live traffic and without waiting at red lights.'}</p>
          </div>
        )}
      </section>

      {!realOnly && <HospitalMap />}
      {!realOnly && <BookingLink />}

      <div className="page-columns">
        <section>
          <h2>Ambulances</h2>
          <ul className="rows two">
            {ambulances.map((ambulance) => (
              <li key={ambulance.id}>
                <span><strong>{ambulance.code}</strong><br /><span className="muted">{ambulance.duty === 'ON' ? 'On duty' : 'Off duty'}</span></span>
                <AmbulanceBadge ambulance={ambulance} />
              </li>
            ))}
          </ul>
          <form
            className="add-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const { position } = places.find(({ id }) => id === new FormData(form).get('place'));
              if (await change('Ambulance added. Now add a driver for it.', () => addOwnAmbulance(position))) form.reset();
            }}
          >
            <PlaceField junctions={places} label="New ambulance waits at" />
            <button type="submit" disabled={full}>Add ambulance</button>
          </form>
          {full && <p className="muted">{plan.expired ? 'Your demo plan has expired.' : 'Your plan has no room for more ambulances.'}</p>}
        </section>

        <section>
          <h2>Drivers</h2>
          {login && <NewPassword {...login} receiver="the driver" onClose={() => setLogin(null)} />}
          {drivers.length === 0 && <p>Add a driver for each ambulance. Without one, an ambulance gets no calls.</p>}
          <ul className="rows two">
            {drivers.map(({ id, username, ambulance, disabled, assessed, critical }) => (
              <li key={id} className={disabled ? 'disabled' : undefined}>
                <span><strong>{username}</strong><br /><span className="muted">{ambulance ?? 'Ambulance retired'}{disabled && ', disabled'}{assessed !== undefined && <><br />{describeCritical({ assessed, critical }, countedDays)}</>}</span></span>
                <span className="buttons">
                  <RemoveButton label="Reset password" onConfirm={() => makeLogin(() => resetDriverPassword(id))} />
                  {disabled
                    ? <button type="button" onClick={() => change(`${username} can log in again.`, () => setDriverDisabled(id, false))}>Enable</button>
                    : <RemoveButton label="Disable" onConfirm={() => change(`${username} is logged out and disabled.`, () => setDriverDisabled(id, true))} />}
                </span>
              </li>
            ))}
          </ul>
          {countedDays && drivers.length > 0 && (
            <p className="muted">These counts are for information and do not prove misuse. Some drivers get more critical patients than others, and confirming a patient who was reported as critical counts too.</p>
          )}
          <form
            className="add-form"
            onSubmit={(event) => {
              event.preventDefault();
              const ambulanceId = new FormData(event.currentTarget).get('ambulance');
              makeLogin(() => addDriver(ambulanceId));
            }}
          >
            <label>New driver for
              <select name="ambulance" required defaultValue="">
                <option value="" disabled>Choose an ambulance</option>
                {ambulances.map(({ id, code }) => <option key={id} value={id}>{code}</option>)}
              </select>
            </label>
            <button type="submit" className={drivers.length === 0 ? 'primary' : undefined}>Add driver</button>
          </form>
        </section>
      </div>

      <section>
        <h2>Arrived patients</h2>
        {arrived.length === 0 ? <p className="muted">When an ambulance has brought a patient to you, it appears here.</p> : (
          <div className="table-scroll">
            <table className="text-table">
              <thead><tr><th scope="col">Called</th><th scope="col">Patient</th><th scope="col">Severity</th><th scope="col">Ambulance</th><th scope="col">Call to arrival</th></tr></thead>
              <tbody>
                {arrived.map(({ id, type, severity, calledAt, ambulance, tripSeconds }) => (
                  <tr key={id}>
                    <th scope="row">{time(calledAt)}</th>
                    <td>{TYPES[type]}</td>
                    <td><Severity level={severity} /></td>
                    <td>{ambulance ?? 'Not one of yours'}</td>
                    <td>{formatDuration(tripSeconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2>Severity log</h2>
        {severityLog.length === 0 ? <p className="muted">When a driver confirms or changes how urgent a patient is, it appears here.</p> : (
          <div className="table-scroll">
            <table className="text-table">
              <thead><tr><th scope="col">Time</th><th scope="col">Patient</th><th scope="col">Decision</th><th scope="col">By</th></tr></thead>
              <tbody>
                {severityLog.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{time(entry.at)}</th>
                    <td>{TYPES[entry.type]}</td>
                    <td>{describeChange(entry)}</td>
                    <td>{entry.ambulance ? `${entry.by}, ${entry.ambulance}` : 'Another ambulance'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Plan plan={plan} plans={plans} count={ambulances.length} onChoose={(key) => change(`${plans[key].name} plan chosen. Nothing was charged.`, () => choosePlan(key))} />
    </main>
  );
}
