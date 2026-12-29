import { useCallback, useEffect, useState } from 'react';
import { getPlaces, getRegistrationStatus, registerHospital } from '../api/rest.js';
import { NumberField, PlaceField, SpecialtyFields } from '../components/HospitalFields.jsx';
import Logo from '../components/Logo.jsx';
import { useAttempt } from '../hooks/useAttempt.js';

const MAX_AMBULANCES = 5;

function RegisterForm() {
  const [places, setPlaces] = useState(null);
  const [count, setCount] = useState(1);
  const [sending, setSending] = useState(false);
  const { error, attempt } = useAttempt();

  const load = useCallback(() => attempt(async () => setPlaces(await getPlaces())), [attempt]);
  useEffect(() => { load(); }, [load]);

  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const placeOf = (id) => places.find((place) => place.id === id).position;
    setSending(true);
    const answer = await attempt(() => registerHospital({
      name: values.get('name'),
      position: placeOf(values.get('place')),
      specialties: values.getAll('specialties'),
      totalBeds: Number(values.get('totalBeds')),
      ambulances: values.getAll('start').map(placeOf),
      driverPassword: values.get('driverPassword'),
    }));
    setSending(false);
    if (answer) window.location.hash = `#/register/${answer.code}`;
  }

  return (
    <>
      <h1>Register your hospital</h1>
      <p className="muted">Add a hospital and its ambulances to the simulation of Indiranagar, Bengaluru. An administrator checks every request. This is a simulation, not a real emergency service.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {!places && (error
        ? <button type="button" onClick={load}>Try again</button>
        : <p className="muted" role="status">Loading. If the server was asleep, this can take about a minute.</p>)}
      {places && (
        <form onSubmit={submit}>
          <h2>Hospital</h2>
          <label>Name<input name="name" minLength="3" maxLength="60" autoComplete="off" required /></label>
          <div className="pair">
            <PlaceField junctions={places} label="Nearest junction" />
            <NumberField label="Beds" name="totalBeds" min="1" max="500" defaultValue="5" />
          </div>
          <SpecialtyFields />

          <h2>Ambulances</h2>
          {Array.from({ length: count }, (_, i) => (
            <PlaceField key={i} junctions={places} name="start" label={`Ambulance ${i + 1} waits at`} />
          ))}
          <div className="buttons">
            {count < MAX_AMBULANCES && <button type="button" onClick={() => setCount(count + 1)}>Add another ambulance</button>}
            {count > 1 && <button type="button" onClick={() => setCount(count - 1)}>Remove the last one</button>}
          </div>

          <h2>Driver login</h2>
          <label>
            Choose one password for all your drivers
            <input name="driverPassword" type="password" minLength="8" maxLength="200" autoComplete="new-password" aria-describedby="password-help" required />
          </label>
          <p id="password-help" className="muted">At least 8 characters. Do not use a password that you have anywhere else. The usernames appear after approval.</p>
          <button type="submit" className="primary" disabled={sending}>{sending ? 'Sending…' : 'Send for approval'}</button>
        </form>
      )}
    </>
  );
}

function RegistrationStatus({ code }) {
  const [registration, setRegistration] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setRegistration(await getRegistrationStatus(code))), [attempt, code]);
  useEffect(() => { load(); }, [load]);

  if (!registration) {
    return (
      <>
        <h1>Your registration</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="muted" role="status">Loading…</p>}
        {error && <button type="button" onClick={load}>Try again</button>}
      </>
    );
  }
  const { status, name, ambulanceCount, drivers } = registration;
  return (
    <>
      {status === 'PENDING' && (
        <>
          <h1>Waiting for approval</h1>
          <p role="status">{name} was sent with {ambulanceCount} {ambulanceCount === 1 ? 'ambulance' : 'ambulances'}. An administrator has to approve it.</p>
          <p><strong>Save the address of this page now.</strong> It is the only way to see the answer, and anyone who has it can see it too.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="primary" onClick={load}>Check again</button>
        </>
      )}
      {status === 'APPROVED' && (
        <>
          <h1>{name} is approved</h1>
          <p>It is part of the simulation now. Drivers log in with these usernames and the password you chose.</p>
          <table>
            <thead><tr><th scope="col">Ambulance</th><th scope="col">Username</th></tr></thead>
            <tbody>{drivers.map(({ code: ambulance, username }) => <tr key={ambulance}><td>{ambulance}</td><td><strong>{username}</strong></td></tr>)}</tbody>
          </table>
          <a href="#/login">Go to the login</a>
        </>
      )}
      {status === 'REJECTED' && (
        <>
          <h1>{name} was not approved</h1>
          <p>Nothing was added to the simulation. You can <a href="#/register">send a new request</a>.</p>
        </>
      )}
    </>
  );
}

/** @param {string} [code]  the secret part of the private status address */
export default function RegisterPage({ code }) {
  return (
    <main className="centre-page">
      <div className="register">
        <Logo />
        {code ? <RegistrationStatus key={code} code={code} /> : <RegisterForm />}
      </div>
    </main>
  );
}
