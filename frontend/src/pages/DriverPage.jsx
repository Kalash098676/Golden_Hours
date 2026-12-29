import { useEffect, useRef, useState } from 'react';
import { getOwnAmbulance, setCondition, setDuty, startFoundPatient } from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import ConditionButtons from '../components/ConditionButtons.jsx';
import DriverSetup from '../components/DriverSetup.jsx';
import TripSteps from '../components/TripSteps.jsx';
import { setupSteps } from '../driverSteps.js';
import { LANGUAGES, readLanguage, saveLanguage, TEXTS } from '../driverText.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useDriverLocation } from '../hooks/useDriverLocation.js';
import { formatDuration } from '../labels.js';
import { createCityMap } from '../map/cityMap.js';

/** For a patient whom the driver meets without a call: what happened, and how urgent it is. */
function FoundPatient({ text }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('accident');
  if (!open) {
    return (
      <>
        <p className="muted">{text.noJob}</p>
        <h3>{text.found}</h3>
        <button type="button" className="found-button" onClick={() => setOpen(true)}>{text.foundButton}</button>
      </>
    );
  }
  return (
    <>
      <label className="found-type">
        {text.kind}
        <select value={type} onChange={(event) => setType(event.target.value)}>
          {Object.entries(text.types).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <h3>{text.condition}</h3>
      <ConditionButtons text={text} onChoose={(severity, reason) => startFoundPatient({ type, severity, reason })} />
      <button type="button" className="link" onClick={() => setOpen(false)}>{text.cancel}</button>
    </>
  );
}

/** The phone moves the ambulance, but its place does not reach the server. */
function LocationWarning({ text, location, onTrip }) {
  return (
    <div className="notice" role="alert">
      <h3>{text.lostTitle}</h3>
      <p>{onTrip ? text.lostOnTrip : text.lostFree}</p>
      {location.problem && <p>{text.locationProblems[location.problem]}</p>}
      {location.error && <p>{text.notSaved} <span lang="en">{location.error}</span></p>}
      {!location.sharing && <button type="button" onClick={location.share}>{text.shareAgain}</button>}
      {onTrip && <button type="button" onClick={() => location.demo()}>{text.simulatorFinishes}</button>}
    </div>
  );
}

/** The server sends drivers only their own data, so this page shows whatever arrives. */
export default function DriverPage({ onConnection }) {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const [ambulance, setAmbulance] = useState(null);
  const [job, setJob] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [following, setFollowing] = useState(true);
  const [language, setLanguage] = useState(readLanguage);
  const [hospitalName, setHospitalName] = useState(null);
  const location = useDriverLocation();
  const { error: dutyError, attempt } = useAttempt();
  const text = TEXTS[language];

  useEffect(() => {
    getOwnAmbulance().then((own) => setHospitalName(own.hospitalName), () => {}); // the page works without it
  }, []);

  const tap = useRef(null); // the map below is created only once
  useEffect(() => {
    tap.current = location.picking ? location.demo : null;
    if (location.picking) mapElement.current.scrollIntoView({ block: 'start' });
  }, [location.picking, location.demo]);

  const followingNow = useRef(true); // the socket handler below is created only once
  useEffect(() => { followingNow.current = following; }, [following]);

  useEffect(() => {
    const map = createCityMap(mapElement.current, { onClick: (position) => tap.current?.(position), onFollowEnd: () => setFollowing(false) });
    cityMap.current = map;
    const socket = openSocket({
      onStatus: onConnection,
      onMessage({ type, payload }) {
        if (type === 'snapshot') {
          map.applySnapshot(payload);
          setAmbulance(payload.ambulances[0] ?? null);
          setJob(payload.emergencies[0] ?? null);
          setLoaded(true);
          if (payload.ambulances[0] && followingNow.current) map.follow(payload.ambulances[0].id);
        } else if (type === 'state') {
          map.applyState(payload);
          setAmbulance((old) => (payload.ambulances[0] ? { ...old, ...payload.ambulances[0] } : null));
        } else if (type === 'route.updated') {
          map.setRoute(payload.ambulanceId, payload.route);
        } else if (type === 'emergency.updated') {
          map.setEmergency(payload);
          setJob(payload.status === 'COMPLETED' ? null : payload);
        }
      },
    });
    return () => {
      socket.close();
      map.destroy();
      onConnection(null);
    };
  }, [onConnection]);

  const withPatient = job?.status === 'ON_SCENE' || job?.status === 'TO_HOSPITAL';
  const confirmed = job?.severityLog.length > 0;

  const steps = ambulance && setupSteps(ambulance, location.sharing);
  const ready = steps?.onDuty;
  const phoneLost = ambulance?.duty === 'ON'
    && (ambulance.location === 'LOST' || (ambulance.location === 'GPS' && (!location.sharing || location.silent)));

  function follow(on) {
    setFollowing(on);
    cityMap.current.follow(on ? ambulance.id : null);
  }

  return (
    <div className="layout">
      <main className={location.picking ? 'map-area picking' : 'map-area'}><div className="map" ref={mapElement} aria-label={text.map} />
        {location.picking && (
          <div className="map-hint" lang={language}>
            <span role="status">{text.tapNow}</span>
            <button type="button" onClick={location.stopPicking}>{text.cancel}</button>
          </div>
        )}
      </main>
      <aside className="panel" lang={language}>
        <section>
          <div className="segments spaced" role="group" aria-label="Language, भाषा, ಭಾಷೆ">
            {Object.entries(LANGUAGES).map(([key, name]) => (
              <button key={key} type="button" lang={key} aria-pressed={language === key} onClick={() => { setLanguage(key); saveLanguage(key); }}>{name}</button>
            ))}
          </div>
          <h2>{text.yourAmbulance}</h2>
          {ambulance ? (
            <>
              <p className="clock">{ambulance.code}</p>
              <p>{ambulance.atRed ? text.waitingAtRed : (!job && ['NEW', 'OFF'].includes(ambulance.duty) && text.offDuty) || text.statuses[ambulance.status]}</p>
              {ambulance.etaSeconds != null && (
                <p className="muted">{text.arriving(formatDuration(ambulance.etaSeconds), ambulance.speedKmh)}</p>
              )}
            </>
          ) : (
            <p className="muted">{loaded ? text.outOfService : text.loading}</p>
          )}
          <label className="toggle">
            <input type="checkbox" checked={following} disabled={!ambulance} onChange={(event) => follow(event.target.checked)} />
            {text.keepMap}
          </label>
        </section>
        {phoneLost && (job || location.silent) && (
          <section><LocationWarning text={text} location={location} onTrip={job !== null} /></section>
        )}
        {ambulance && !job && !ready && (
          <section>
            <h2>{text.setup}</h2>
            <DriverSetup text={text} ambulance={ambulance} hospitalName={hospitalName} steps={steps} location={location} />
          </section>
        )}
        {(job || ready || !ambulance) && <section>
          <h2>{text.currentJob}</h2>
          {job ? (
            <>
            <ul className="cards">
              <li>
                <span className="card-title">
                  <strong>{text.types[job.type]}</strong>
                  <span className={`severity severity-${job.severity}`}>{text.severities[job.severity]}</span>
                </span>
                <TripSteps status={job.status} labels={text.statuses} />
                <span className="muted">{job.hospitalName ?? text.waitingForBed}</span>
              </li>
            </ul>
            {ambulance?.priority && (
              <div className={`priority priority-${ambulance.priority}`}>
                <h3>{text.signals}: {text.priorities[ambulance.priority][0]}</h3>
                <p>{text.priorities[ambulance.priority][1]}</p>
                <p role="status">{text.signalNow[ambulance.signalNow]}</p>
              </div>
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
          ) : ambulance ? <FoundPatient text={text} /> : <p className="muted">{text.noJob}</p>}
        </section>}
        {ready && (
          <section>
            <h2>{text.onDuty}</h2>
            <p>{ambulance.location === 'GPS' ? text.gpsActive : text.demoActive}</p>
            {!job && <button type="button" className="found-button" onClick={() => attempt(() => setDuty(false))}>{text.goOffDuty}</button>}
            {dutyError && <p className="error" role="alert">{text.notSaved} <span lang="en">{dutyError}</span></p>}
          </section>
        )}
        <section><p className="muted">{text.simulation}</p></section>
      </aside>
    </div>
  );
}
