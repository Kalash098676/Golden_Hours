import { useCallback, useEffect, useState } from 'react';
import {
  addDriver, addOwnAmbulance, choosePlan, getHospitalAccount, getOwnHospital, getPlaces, resetDriverPassword, setDriverDisabled,
} from '../api/rest.js';
import { PlaceField } from '../components/HospitalFields.jsx';
import RemoveButton from '../components/RemoveButton.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { describeAmbulance, describeChange, formatDuration, SEVERITIES, STATUSES, TYPES } from '../labels.js';

const LIVE_EVERY_MS = 3000;
const ACCOUNT_EVERY_MS = 20_000; // the severity log

const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
const time = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const Severity = ({ level }) => <span className={`severity severity-${level}`}>{SEVERITIES[level]}</span>;

/** The only moment when a password is visible, because the server keeps just a hash. */
function NewPassword({ username, password, onClose }) {
  return (
    <div className="new-password" role="status">
      <p>Login for <strong>{username}</strong></p>
      <p className="password">{password}</p>
      <p className="muted">Give this password to the driver now. It is shown only once.</p>
      <button type="button" onClick={onClose}>Done</button>
    </div>
  );
}

function Plan({ plan, plans, count, onChoose }) {
  const { name, ambulances } = plans[plan.key];
  return (
    <section>
      <h3>Plan <span className="tag">demo, no payment</span></h3>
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
  const { error, attempt } = useAttempt();

  const loadLive = useCallback(() => getOwnHospital().then(
    (next) => { setLive(next); setLiveError(''); },
    (failure) => setLiveError(failure.message),
  ), []);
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
  const { name, freeBeds, totalBeds, ambulances, incoming } = live;
  const { plan, plans, drivers, severityLog } = account;
  const onDuty = ambulances.filter(({ duty }) => duty === 'ON').length;
  const full = plan.expired || ambulances.length >= plans[plan.key].ambulances;

  return (
    <main className="page">
      <h2>{name}</h2>
      <p className="muted">This is a simulation. No real patients, beds or signals are involved.</p>
      {(error || liveError) && <p className="error" role="alert">{error || liveError}</p>}
      <p className="saved" role="status">{done}</p>

      <dl className="facts">
        <div><dt>Free beds</dt><dd>{freeBeds} <span>of {totalBeds}</span></dd></div>
        <div><dt>Patients on the way</dt><dd>{incoming.length}</dd></div>
        <div><dt>Ambulances on duty</dt><dd>{onDuty} <span>of {ambulances.length}</span></dd></div>
      </dl>

      <section>
        <h3>Incoming patients</h3>
        {incoming.length === 0 ? <p className="muted">Nobody is on the way. New patients appear here by themselves.</p> : (
          <div className="table-scroll">
            <table className="text-table">
              <thead><tr><th scope="col">Type</th><th scope="col">Severity</th><th scope="col">Now</th><th scope="col">Ambulance</th><th scope="col">Arrives in about</th></tr></thead>
              <tbody>
                {incoming.map(({ id, type, severity, confirmed, status, ambulance, arrivalSeconds }) => (
                  <tr key={id}>
                    <th scope="row">{TYPES[type]}</th>
                    <td><Severity level={severity} />{confirmed && <span className="muted">set by the crew</span>}</td>
                    <td>{STATUSES[status]}</td>
                    <td>{ambulance ?? 'Not one of yours'}</td>
                    <td><strong>{arrivalSeconds === null ? 'Unknown, no location' : formatDuration(arrivalSeconds)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">In simulated time, without waiting at red lights.</p>
          </div>
        )}
      </section>

      <div className="page-columns">
        <section>
          <h3>Ambulances</h3>
          <ul className="rows two">
            {ambulances.map((ambulance) => (
              <li key={ambulance.id}>
                <span><strong>{ambulance.code}</strong><br /><span className="muted">{ambulance.duty === 'ON' ? 'On duty' : 'Off duty'}</span></span>
                <span>{describeAmbulance(ambulance)}</span>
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
          <h3>Drivers</h3>
          {login && <NewPassword {...login} onClose={() => setLogin(null)} />}
          {drivers.length === 0 && <p>Add a driver for each ambulance. Without one, an ambulance gets no calls.</p>}
          <ul className="rows two">
            {drivers.map(({ id, username, ambulance, disabled }) => (
              <li key={id} className={disabled ? 'disabled' : undefined}>
                <span><strong>{username}</strong><br /><span className="muted">{ambulance ?? 'Ambulance retired'}{disabled && ', disabled'}</span></span>
                <span className="buttons">
                  <RemoveButton label="Reset password" onConfirm={() => makeLogin(() => resetDriverPassword(id))} />
                  {disabled
                    ? <button type="button" onClick={() => change(`${username} can log in again.`, () => setDriverDisabled(id, false))}>Enable</button>
                    : <RemoveButton label="Disable" onConfirm={() => change(`${username} is logged out and disabled.`, () => setDriverDisabled(id, true))} />}
                </span>
              </li>
            ))}
          </ul>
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
        <h3>Severity log</h3>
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
