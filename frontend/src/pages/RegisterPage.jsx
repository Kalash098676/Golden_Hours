import { useCallback, useEffect, useState } from 'react';
import { getPlaces, getRegistrationStatus, registerHospital } from '../api/rest.js';
import CopyButton from '../components/CopyButton.jsx';
import { NumberField, PlaceField, SpecialtyFields } from '../components/HospitalFields.jsx';
import Logo from '../components/Logo.jsx';
import { useAttempt } from '../hooks/useAttempt.js';

const MAX_AMBULANCES = 5;
const CHECK_EVERY_MS = 30_000;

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
      password: values.get('password'),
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

          <h2>Your login</h2>
          <label>
            Choose a password for the hospital account
            <input name="password" type="password" minLength="8" maxLength="200" autoComplete="new-password" aria-describedby="password-help" required />
          </label>
          <p id="password-help" className="muted">At least 8 characters. Do not use a password that you have anywhere else. Your username appears after approval. Then you add your drivers, and each one gets an own password.</p>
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

  const waiting = registration?.status === 'PENDING';
  useEffect(() => {
    if (!waiting) return undefined;
    // A failed check is tried again later without a message. The button below shows problems.
    const timer = setInterval(() => getRegistrationStatus(code).then(setRegistration, () => {}), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, code]);

  if (!registration) {
    return (
      <>
        <h1>Your registration</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="muted" role="status">Loading…</p>}
        {error && <button type="button" onClick={load}>Try again</button>}
      </>
    );
  }
  const { status, name, ambulanceCount, username } = registration;
  return (
    <>
      {status === 'PENDING' && (
        <>
          <h1>Waiting for approval</h1>
          <p role="status">{name} was sent with {ambulanceCount} {ambulanceCount === 1 ? 'ambulance' : 'ambulances'}. An administrator has to approve it.</p>
          <p><strong>Save the private link of this page now.</strong> It is the only way to see the answer, and anyone who has it can see it too.</p>
          <CopyButton label="Copy private link" className="primary" text={window.location.href} />
          <p className="muted">While this page is open, it checks for an answer every 30 seconds.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" onClick={load}>Check now</button>
        </>
      )}
      {status === 'APPROVED' && (
        <>
          <h1>{name} is approved</h1>
          <p>It is part of the simulation now. Log in with this username and the password you chose.</p>
          <p className="big-name">{username}</p>
          <p>Then add a driver for each ambulance. An ambulance gets calls after its driver has gone on duty.</p>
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
