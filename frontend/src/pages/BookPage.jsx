import { useCallback, useEffect, useRef, useState } from 'react';
import { bookAmbulance, openBooking } from '../api/rest.js';
import { DemoWarning, HelpNumbers } from '../components/DemoWarning.jsx';
import Logo from '../components/Logo.jsx';
import PlaceSearch from '../components/PlaceSearch.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { BOOKING_ANSWERS, TYPES } from '../labels.js';
import { createPickMap } from '../map/pickMap.js';
import { metersBetween } from '../map/places.js';

const QUESTIONS = { unconscious: 'Is the patient unconscious?', notBreathing: 'Is the patient not breathing?', chestPain: 'Does the patient have chest pain?', heavyBleeding: 'Is the patient bleeding heavily?' };

function BookForm({ code, centre, bbox, radiusKm, types }) {
  const element = useRef(null);
  const map = useRef(null);
  const requestKey = useRef(null); // the same for every try, so that two presses are one call
  const [place, setPlace] = useState(null);
  const [answers, setAnswers] = useState({});
  const [sending, setSending] = useState(false);
  const { error, setError, attempt } = useAttempt();
  const isInside = (position) => (radiusKm ? metersBetween(centre, position) <= radiusKm * 1000
    : position[0] >= bbox[0] && position[0] <= bbox[2] && position[1] >= bbox[1] && position[1] <= bbox[3]);
  const outside = place !== null && !isInside(place);

  useEffect(() => {
    map.current = createPickMap(element.current, { centre, zoom: 14, onPick: setPlace });
    if (radiusKm) map.current.fit({ centre, radiusKm });
    return () => map.current.destroy();
  }, [centre, radiusKm]);
  useEffect(() => {
    map.current.draw({ circle: radiusKm && { centre, radiusKm }, pins: place ? [{ kind: 'patient', text: '!', title: 'The patient', position: place }] : [] });
  }, [place, centre, radiusKm]);

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    const values = new FormData(event.currentTarget);
    if (!place) { setError('Show where the patient is: use your location, or tap the map.'); return; }
    setSending(true);
    requestKey.current ??= crypto.randomUUID();
    const answer = await attempt(() => bookAmbulance({
      code, position: place, phone: values.get('phone'), type: values.get('type'), requestKey: requestKey.current,
      answers: Object.fromEntries(Object.keys(QUESTIONS).map((question) => [question, answers[question] === true])),
    }).catch((failure) => { if (failure.code === 'KEY_USED') requestKey.current = null; throw failure; }));
    setSending(false);
    if (answer) window.location.hash = `#/track/${answer.code}`;
  }

  if (types.length === 0) return <p className="notice" role="alert">No hospital here can take a patient right now. <HelpNumbers /></p>;
  return (
    <form onSubmit={submit}>
      <h2>Where is the patient?</h2>
      <PlaceSearch withSearch={false} onFound={(position) => { setPlace(position); map.current.show(position); }} />
      <p role="status" className="pick-hint">{place ? 'Tap the map again to move the pin.' : 'Or tap the place on the map. The circle is the area of this hospital.'}</p>
      <div className="pick-map" ref={element} aria-label="Map to choose where the patient is" />
      {outside && <p className="notice" role="alert"><strong>This place is outside the area of this hospital.</strong> No ambulance can be sent there. <HelpNumbers /></p>}

      <h2>What happened?</h2>
      <label>Kind of emergency
        <select name="type" required defaultValue="">
          <option value="" disabled>Choose</option>
          {types.map((type) => <option key={type} value={type}>{TYPES[type]}</option>)}
        </select>
      </label>
      {Object.entries(QUESTIONS).map(([key, question]) => (
        <fieldset key={key} className="yes-no">
          <legend>{question}</legend>
          {[[true, 'Yes'], [false, 'No']].map(([value, label]) => (
            <label key={label} className="check"><input type="radio" name={key} required checked={answers[key] === value} onChange={() => setAnswers({ ...answers, [key]: value })} />{label}</label>
          ))}
        </fieldset>
      ))}
      <p className="muted" role="status">{Object.values(answers).includes(true) ? `Critical: ${Object.keys(QUESTIONS).filter((key) => answers[key]).map((key) => BOOKING_ANSWERS[key].toLowerCase()).join(', ')}.` : 'If one answer is yes, the patient counts as critical. The crew can change it later.'}</p>

      <label>Your phone number
        <input name="phone" type="tel" autoComplete="tel" inputMode="tel" minLength="10" maxLength="25" required aria-describedby="phone-help" />
      </label>
      <p id="phone-help" className="muted">Only the crew of your ambulance sees your number and the exact place. Staff can look them up, and each look is written down. Both are deleted from the call when the trip ends. This is a demo, so you can write a made-up number.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={sending || outside}>{sending ? 'Sending…' : 'Request ambulance (demo)'}</button>
    </form>
  );
}

/** @param {string} code  the secret part of the booking link of a hospital */
export default function BookPage({ code }) {
  const [page, setPage] = useState(null);
  const { error, attempt } = useAttempt();
  const load = useCallback(() => attempt(async () => setPage(await openBooking(code))), [attempt, code]);
  useEffect(() => { load(); }, [load]);
  return (
    <main className="centre-page">
      <div className="register">
        <DemoWarning />
        <Logo />
        <h1>{page ? `Ambulance of ${page.hospitalName}` : 'Request an ambulance'}</h1>
        {!page && !error && <p className="muted" role="status">Loading. If the server was asleep, this can take about a minute.</p>}
        {!page && error && <><p className="error" role="alert">{error}</p><button type="button" onClick={load}>Try again</button></>}
        {page && <BookForm code={code} {...page} />}
      </div>
    </main>
  );
}
