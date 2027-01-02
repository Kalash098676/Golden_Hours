import { useEffect, useRef, useState } from 'react';
import { trackBooking } from '../api/rest.js';
import CopyButton from '../components/CopyButton.jsx';
import { DemoWarning } from '../components/DemoWarning.jsx';
import Logo from '../components/Logo.jsx';
import { describeTracking, ESTIMATED, minutesOf, SEVERITIES, TYPES } from '../labels.js';
import { createPickMap } from '../map/pickMap.js';

const EVERY_MS = 2000;
const STEPS = {
  WAITING: 'Looking for an ambulance', TO_PATIENT: 'The ambulance is on its way to you', ON_SCENE: 'The ambulance is with the patient', TO_HOSPITAL: 'On the way to the hospital',
};
const km = (meters) => `${(meters / 1000).toFixed(1)} km`;

/** The private page of one trip. It ends with the trip. @param {string} code  the secret part of its address */
export default function TrackPage({ code }) {
  const element = useRef(null);
  const map = useRef(null);
  const [trip, setTrip] = useState(null);
  const [ended, setEnded] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let active = true;
    let timer;
    async function update() {
      try {
        const next = await trackBooking(code);
        if (!active) return;
        setTrip(next);
        setProblem('');
      } catch (error) {
        if (!active) return;
        if (error.status === 410 || error.status === 404) { setEnded(error.message); setTrip(null); return; }
        setProblem(error.message); // the place on the page is old now, and the page says so
      }
      timer = setTimeout(update, EVERY_MS);
    }
    update();
    return () => { active = false; clearTimeout(timer); };
  }, [code]);

  const shown = trip !== null;
  useEffect(() => {
    if (!shown) return undefined;
    map.current = createPickMap(element.current, { onPick: () => {} });
    return () => { map.current.destroy(); map.current = null; };
  }, [shown]);
  const fitted = useRef('');
  useEffect(() => {
    if (!trip) return;
    const { ambulance, patient, status } = trip;
    map.current.draw({
      path: ambulance?.route ?? null,
      pins: [
        ...(status === 'TO_HOSPITAL' ? [] : [{ kind: 'patient', text: '!', title: 'The patient', position: patient }]),
        ...(ambulance?.position ? [{ kind: 'ambulance', text: 'A', title: `Ambulance ${ambulance.code}`, position: ambulance.position }] : []),
      ],
    });
    const key = `${status} ${ambulance?.code ?? ''}`;
    if (fitted.current === key) return; // the visitor may have moved the map since
    fitted.current = key;
    map.current.showAll([patient, ...(ambulance?.position ? [ambulance.position] : []), ...(ambulance?.route ?? [])]);
  }, [trip]);

  const ambulance = trip?.ambulance;
  const tracking = ambulance && describeTracking({ location: ambulance.lost ? 'LOST' : ambulance.source === 'GPS' ? 'GPS' : 'DEMO', gps: ambulance.ageSeconds === null ? null : { ageSeconds: ambulance.ageSeconds } });
  return (
    <main className="centre-page">
      <div className="register">
        <DemoWarning />
        <Logo />
        {ended && <><h1>This link has ended</h1><p role="status">{ended}</p></>}
        {!trip && !ended && <p className={problem ? 'error' : 'muted'} role="status">{problem || 'Loading…'}</p>}
        {trip && (
          <>
            <h1 aria-live="polite">{STEPS[trip.status]}</h1>
            <p><span className={`severity severity-${trip.severity}`}>{SEVERITIES[trip.severity]}</span> {TYPES[trip.type]}{trip.hospitalName && `, to ${trip.hospitalName}`}</p>
            {problem && <p className="notice" role="alert">No connection. What you see is old. {problem}</p>}
            {trip.noneFree && <p className="notice" role="alert"><strong>No ambulance is free right now.</strong> Your request stays open, and the next free ambulance comes to you. Keep this page open.</p>}
            {ambulance && (
              <>
                <p><strong>{ambulance.code}</strong> <span className={`badge ${tracking.tone}`}>{tracking.text}</span> <span className="muted">{ambulance.lost ? 'Its place is not known right now, so it is not on the map.' : tracking.detail}</span></p>
                {ambulance.etaSeconds !== null && (
                  <p className="track-eta"><strong>{problem ? '–' : `About ${minutesOf(ambulance.etaSeconds)} min`}</strong> {ambulance.metersLeft !== null && !problem && `${km(ambulance.metersLeft)} by road`}</p>
                )}
                {trip.toHospital && <p className="muted">Then to the hospital: {km(trip.toHospital.meters)}, about {minutesOf(trip.toHospital.seconds)} min.</p>}
                <p className="muted">{ESTIMATED}</p>
              </>
            )}
            <div className="pick-map" ref={element} aria-label="Map with your ambulance" />
            <p><strong>This page is private.</strong> Anyone who has its link can see your place, and it stops working when the trip ends.</p>
            <CopyButton label="Copy private link" text={window.location.href} />
          </>
        )}
      </div>
    </main>
  );
}
