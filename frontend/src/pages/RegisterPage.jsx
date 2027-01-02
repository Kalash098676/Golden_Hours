import { useCallback, useEffect, useRef, useState } from 'react';
import { getPlaces, getRegistrationOptions, getRegistrationStatus, registerHospital } from '../api/rest.js';
import CopyButton from '../components/CopyButton.jsx';
import { NumberField, PlaceField, SpecialtyFields } from '../components/HospitalFields.jsx';
import Logo from '../components/Logo.jsx';
import { MapState } from '../components/MapState.jsx';
import PlaceSearch from '../components/PlaceSearch.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { createPickMap } from '../map/pickMap.js';
import { metersBetween } from '../map/places.js';

const MAX_AMBULANCES = 5;
const CHECK_EVERY_MS = 30_000;
const CHECK_MAP_MS = 4000; // building it takes about a minute

const PasswordField = () => (
  <>
    <h2>Your login</h2>
    <label>
      Choose a password for the hospital account
      <input name="password" type="password" minLength="8" maxLength="200" autoComplete="new-password" aria-describedby="password-help" required />
    </label>
    <p id="password-help" className="muted">At least 8 characters. Do not use a password that you have anywhere else. Your username appears after approval. Then you add your drivers, and each one gets an own password.</p>
  </>
);

/** With real ambulances there is one area, and a hospital joins it. */
function JoinForm() {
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

          <PasswordField />
          <button type="submit" className="primary" disabled={sending}>{sending ? 'Sending…' : 'Send for approval'}</button>
        </form>
      )}
    </>
  );
}

/** A new hospital anywhere: the place, the circle around it, and where its ambulances wait. */
function AreaForm({ maxRadiusKm, maxAmbulances }) {
  const mapElement = useRef(null);
  const map = useRef(null);
  const handlePick = useRef(null);
  const [place, setPlace] = useState(null);
  const [radiusKm, setRadiusKm] = useState(Math.min(3, maxRadiusKm));
  const [starts, setStarts] = useState([null]); // null: at the hospital
  const [choosing, setChoosing] = useState(null); // the number of the ambulance that the next tap is for. null: the hospital
  const [sending, setSending] = useState(false);
  const { error, setError, attempt } = useAttempt();

  useEffect(() => {
    map.current = createPickMap(mapElement.current, { onPick: (position) => handlePick.current(position) });
    return () => map.current.destroy();
  }, []);

  function movePlace(position) {
    setPlace(position);
    setChoosing(null);
    setStarts((list) => list.map((start) => (start && metersBetween(position, start) <= radiusKm * 1000 ? start : null))); // the others were near the old place
    setError('');
    map.current.fit({ centre: position, radiusKm });
  }
  useEffect(() => {
    handlePick.current = (position) => {
      if (choosing === null) { movePlace(position); return; }
      if (metersBetween(place, position) > radiusKm * 1000) { setError('An ambulance has to wait inside the circle.'); return; }
      setStarts(starts.map((start, i) => (i === choosing ? position : start)));
      setChoosing(null);
      setError('');
    };
  });

  useEffect(() => {
    map.current.draw({
      circle: place && { centre: place, radiusKm },
      pins: place ? [
        ...starts.flatMap((position, i) => (position ? [{ kind: 'ambulance', text: `${i + 1}`, title: `Ambulance ${i + 1}`, position }] : [])),
        { kind: 'hospital', text: 'H', title: 'The hospital', position: place },
      ] : [],
    });
  }, [place, radiusKm, starts]);

  function changeRadius(event) {
    const next = Number(event.target.value);
    setRadiusKm(next);
    if (!place) return;
    setStarts(starts.map((start) => (start && metersBetween(place, start) <= next * 1000 ? start : null)));
    map.current.fit({ centre: place, radiusKm: next });
  }

  async function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (!place) { setError('Choose where the hospital is: search, use your location, or tap the map.'); return; }
    setSending(true);
    const answer = await attempt(() => registerHospital({
      name: values.get('name'), position: place, radiusKm, specialties: values.getAll('specialties'), totalBeds: Number(values.get('totalBeds')),
      ambulances: starts.map((start) => start ?? place), password: values.get('password'),
    }));
    setSending(false);
    if (answer) window.location.hash = `#/register/${answer.code}`;
  }

  return (
    <form onSubmit={submit}>
      <h2>Hospital</h2>
      <div className="pair">
        <label>Name<input name="name" minLength="3" maxLength="60" autoComplete="off" required /></label>
        <NumberField label="Beds" name="totalBeds" min="1" max="500" defaultValue="5" />
      </div>
      <SpecialtyFields />

      <h2>Location and service area</h2>
      <PlaceSearch label="Find your hospital" onFound={movePlace} />
      <p role="status" className="pick-hint">{choosing !== null ? `Tap where ambulance ${choosing + 1} waits` : place ? 'Tap the map to move the hospital. The circle is the area that your ambulances serve.' : 'Or zoom in and tap your hospital on the map'}</p>
      <div className="pick-map" ref={mapElement} aria-label="Map to choose the place of the hospital" />
      <label>Service radius: {radiusKm} km
        <input type="range" min="1" max={maxRadiusKm} step="0.5" value={radiusKm} onChange={changeRadius} aria-valuetext={`${radiusKm} km`} />
      </label>
      <p className="muted">After the approval, a map of the roads and traffic signals inside this circle is built by itself, from OpenStreetMap.</p>

      <h2>Ambulances</h2>
      <ul className="start-list">
        {starts.map((start, i) => (
          <li key={i}>
            <span>Ambulance {i + 1} waits {start ? 'at the place you chose' : 'at the hospital'}</span>
            {choosing === i
              ? <button type="button" onClick={() => setChoosing(null)}>Cancel</button>
              : <button type="button" disabled={!place} onClick={() => { setChoosing(i); mapElement.current.scrollIntoView({ block: 'center' }); }}>Choose on the map</button>}
          </li>
        ))}
      </ul>
      <div className="buttons">
        {starts.length < maxAmbulances && <button type="button" onClick={() => setStarts([...starts, null])}>Add another ambulance</button>}
        {starts.length > 1 && <button type="button" onClick={() => { setStarts(starts.slice(0, -1)); setChoosing(null); }}>Remove the last one</button>}
      </div>

      <PasswordField />
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={sending}>{sending ? 'Sending…' : 'Send for approval'}</button>
    </form>
  );
}

function RegisterForm() {
  const [options, setOptions] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setOptions(await getRegistrationOptions())), [attempt]);
  useEffect(() => { load(); }, [load]);
  if (options && !options.ownArea) return <JoinForm />;
  return (
    <>
      <h1>Register your hospital</h1>
      <p className="muted">Choose your own service area anywhere, and get your own map, ambulances and simulated traffic signals. An administrator checks every request. This is a simulation, not a real emergency service.</p>
      {!options && error && <><p className="error" role="alert">{error}</p><button type="button" onClick={load}>Try again</button></>}
      {!options && !error && <p className="muted" role="status">Loading. If the server was asleep, this can take about a minute.</p>}
      {options && <AreaForm {...options} />}
    </>
  );
}

function RegistrationStatus({ code }) {
  const [registration, setRegistration] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setRegistration(await getRegistrationStatus(code))), [attempt, code]);
  useEffect(() => { load(); }, [load]);

  const waiting = registration?.status === 'PENDING';
  const building = ['PENDING', 'BUILDING'].includes(registration?.map?.status);
  useEffect(() => {
    if (!waiting && !building) return undefined;
    // A failed check is tried again later without a message. The button below shows problems.
    const timer = setInterval(() => getRegistrationStatus(code).then(setRegistration, () => {}), building ? CHECK_MAP_MS : CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [waiting, building, code]);

  if (!registration) {
    return (
      <>
        <h1>Your registration</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="muted" role="status">Loading…</p>}
        {error && <button type="button" onClick={load}>Try again</button>}
      </>
    );
  }
  const { status, name, ambulanceCount, username, map = null } = registration;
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
          {map && <MapState map={map} />}
          <p>{!map && 'It is part of the simulation now. '}Log in with this username and the password you chose.</p>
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
