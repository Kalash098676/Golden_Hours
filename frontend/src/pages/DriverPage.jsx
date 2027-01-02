import { useEffect, useRef, useState } from 'react';
import { finishStep, getCrewContact, getOwnAmbulance, setCondition, setDuty, startFoundPatient } from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import ConditionButtons from '../components/ConditionButtons.jsx';
import DriverJob from '../components/DriverJob.jsx';
import DriverSetup from '../components/DriverSetup.jsx';
import GpsInfo from '../components/GpsInfo.jsx';
import PushChoice from '../components/PushChoice.jsx';
import { setupSteps } from '../driverSteps.js';
import { LANGUAGES, readLanguage, saveLanguage, TEXTS } from '../driverText.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useDriverLocation } from '../hooks/useDriverLocation.js';
import { createSiren } from '../siren.js';
import { createStepQueue } from '../stepQueue.js';
import { useArea } from '../state/area.jsx';
import { createCityMap } from '../map/cityMap.js';

const sendStep = ({ emergencyId, step, severity, reason }, agoSeconds) => (step ? finishStep({ status: step, emergencyId, agoSeconds }) : setCondition({ emergencyId, severity, reason, agoSeconds }));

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
function LocationWarning({ text, location, onTrip, realOnly, hasTracker }) {
  if (hasTracker) return <div className="notice" role="alert"><h3>{text.lostTitle}</h3><p>{text.trackerLost}</p></div>;
  return (
    <div className="notice" role="alert">
      <h3>{text.lostTitle}</h3>
      <p>{onTrip ? (realOnly ? text.lostOnTripReal : text.lostOnTrip) : text.lostFree}</p>
      {location.problem && <p>{text.locationProblems[location.problem]}</p>}
      {location.error && <p>{text.notSaved} <span lang="en">{location.error}</span></p>}
      {!location.sharing && <button type="button" onClick={location.share}>{text.shareAgain}</button>}
      {onTrip && !realOnly && <button type="button" onClick={() => location.demo()}>{text.simulatorFinishes}</button>}
    </div>
  );
}

/** The server sends drivers only their own data, so this page shows whatever arrives. */
export default function DriverPage({ user, onConnection }) {
  const area = useArea();
  const mapElement = useRef(null);
  const firstPanel = useRef(null);
  const cityMap = useRef(null);
  const [ambulance, setAmbulance] = useState(null);
  const [job, setJob] = useState(null);
  const [trip, setTrip] = useState(null); // the whole way and its signals
  const [takenBack, setTakenBack] = useState(false); // a dispatcher ended the last job
  const [realOnly, setRealOnly] = useState(false); // the simulator may not drive here
  const [loaded, setLoaded] = useState(false);
  const [connection, setConnection] = useState('connecting');
  const [lastUpdate, setLastUpdate] = useState(null); // set when the connection is lost
  const [following, setFollowing] = useState(true);
  const [language, setLanguage] = useState(readLanguage);
  const [own, setOwn] = useState(null); // hospitalName, serviceArea
  const location = useDriverLocation({ area: own?.serviceArea, onTrip: job !== null });
  const [contact, setContact] = useState({ pushKey: null, dispatchPhone: null });
  const { error: dutyError, attempt } = useAttempt();

  // What the driver presses waits on this phone until the server has it.
  const queue = useRef(null);
  const [kept, setKept] = useState({ waiting: [], refused: null });
  useEffect(() => {
    queue.current = createStepQueue({ owner: user.username, send: sendStep, onChange: setKept });
    setKept({ waiting: queue.current.getWaiting(), refused: null });
    return () => queue.current.stop();
  }, [user.username]);
  useEffect(() => { if (connection === 'live') queue.current.flush(); }, [connection]);

  const [soundReady, setSoundReady] = useState(false);
  const [siren] = useState(() => createSiren({ onReady: setSoundReady }));
  useEffect(() => {
    const unlock = () => siren.unlock();
    window.addEventListener('pointerdown', unlock);
    return () => { window.removeEventListener('pointerdown', unlock); siren.stop(); };
  }, [siren]);
  const text = TEXTS[language];

  useEffect(() => {
    getOwnAmbulance().then(setOwn, () => {}); // the page works without it
    getCrewContact().then(setContact, () => {});
  }, []);

  const tap = useRef(null); // the map below is created only once
  useEffect(() => {
    tap.current = location.picking ? location.demo : null;
  }, [location.picking, location.demo]);

  const followingNow = useRef(true); // the socket handler below is created only once
  useEffect(() => { followingNow.current = following; }, [following]);

  useEffect(() => {
    const map = createCityMap(mapElement.current, { centre: area.centre, minZoom: 11, onClick: (position) => tap.current?.(position), onFollowEnd: () => setFollowing(false) });
    cityMap.current = map;
    let lastMessage = null;
    let current = null; // the job on the page
    function endJob(byDispatcher) {
      if (current) map.setEmergency({ ...current, status: 'CANCELLED' }); // removes its marker
      current = null;
      setTrip(null);
      setJob(null);
      setTakenBack(byDispatcher);
    }
    const socket = openSocket({
      onStatus(status) {
        onConnection(status);
        setConnection(status);
        setLastUpdate(lastMessage);
      },
      onMessage({ type, payload }) {
        lastMessage = new Date();
        if (type === 'snapshot') {
          map.applySnapshot(payload);
          setRealOnly(payload.realOnly === true);
          map.setEstimates(payload.realOnly === true);
          if (payload.realOnly) map.setVisible('signals', false);
          setAmbulance(payload.ambulances[0] ?? null);
          current = payload.emergencies[0] ?? null;
          setJob(current);
          setTrip(payload.trips?.[0] ?? null);
          if (current) setTakenBack(false);
          setLoaded(true);
          if (payload.ambulances[0] && followingNow.current) map.follow(payload.ambulances[0].id);
        } else if (type === 'state') {
          map.applyState(payload);
          setAmbulance((old) => (payload.ambulances[0] ? { ...old, ...payload.ambulances[0] } : null));
          // A dispatcher can give the job to another ambulance. The server then stops telling this driver about it.
          if (current && payload.ambulances[0]?.emergencyId !== current.id) endJob(true);
        } else if (type === 'route.updated') {
          map.setRoute(payload.ambulanceId, payload.route);
        } else if (type === 'trip.updated') {
          map.setTrip(payload);
          setTrip(payload.emergencyId ? payload : null);
        } else if (type === 'emergency.updated') {
          map.setEmergency(payload);
          if (['COMPLETED', 'CANCELLED', 'INTERRUPTED'].includes(payload.status)) {
            endJob(payload.status !== 'COMPLETED');
            return;
          }
          current = payload;
          setJob(payload);
          setTakenBack(false);
        }
      },
    });
    return () => {
      socket.close();
      map.destroy();
      onConnection(null);
    };
  }, [onConnection]);

  const steps = ambulance && setupSteps(ambulance, location.sharing, own?.hasTracker);
  const ready = steps?.onDuty;
  const stale = loaded && connection !== 'live'; // nothing on the page is live now
  const located = steps?.located;

  // After choosing a place on the map, go back to the setup step that comes next.
  const returning = useRef(false);
  useEffect(() => {
    if (location.picking) {
      returning.current = true;
      mapElement.current.scrollIntoView({ block: 'start' });
    } else if (returning.current) {
      firstPanel.current.querySelector('.setup [aria-current]')?.scrollIntoView({ block: 'nearest' });
      if (located) returning.current = false; // until then the server has not answered yet
    }
  }, [location.picking, located]);

  const phoneLost = ambulance?.duty === 'ON'
    && (ambulance.location === 'LOST' || (ambulance.location === 'GPS' && !own?.hasTracker && (!location.sharing || location.silent)));

  function follow(on) {
    setFollowing(on);
    cityMap.current.follow(on ? ambulance.id : null);
  }

  const languages = (
    <section>
      <div className="segments" role="group" aria-label="Language, भाषा, ಭಾಷೆ">
        {Object.entries(LANGUAGES).map(([key, name]) => (
          <button key={key} type="button" lang={key} aria-pressed={language === key} onClick={() => { setLanguage(key); saveLanguage(key); }}>{name}</button>
        ))}
      </div>
    </section>
  );
  const duty = ready && (
    <section>
      <h2>{text.onDuty}</h2>
      {own?.hasTracker ? <p>{text.trackerActive}</p> : ambulance.location === 'GPS' ? <GpsInfo text={text} screenOn={location.screenOn} /> : <p>{text.demoActive}</p>}
      {realOnly && <PushChoice text={text} pushKey={contact.pushKey} />}
      {!job && <button type="button" className="found-button" onClick={() => attempt(() => setDuty(false))}>{text.goOffDuty}</button>}
      {dutyError && <p className="error" role="alert">{text.notSaved} <span lang="en">{dutyError}</span></p>}
    </section>
  );

  // On a phone the parts are shown in this order. On a wide screen the map is next to the rest.
  return (
    <div className="layout driver">
      <main className="panel" lang={language} ref={firstPanel}>
        {(stale || (!loaded && connection === 'offline')) && (
          <section>
            <div className="notice" role="alert">
              <h3>{text.offlineTitle}</h3>
              <p>{stale && lastUpdate ? text.offlineInfo(lastUpdate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })) : text.offlineFirst}</p>
            </div>
          </section>
        )}
        {phoneLost && (job || location.silent) && (
          <section><LocationWarning text={text} location={location} onTrip={job !== null} realOnly={realOnly} hasTracker={own?.hasTracker} /></section>
        )}
        {takenBack && !job && (
          <section>
            <div className="notice" role="alert">
              <h3>{text.takenBackTitle}</h3>
              <p>{text.takenBack}</p>
            </div>
          </section>
        )}
        {!job && kept.refused && <section><p className="notice" role="alert">{text.queueRefused} <span lang="en">{kept.refused}</span></p></section>}
        {!job && languages}
        {!ambulance && !job && <section><p className="muted">{loaded ? text.outOfService : text.loading}</p></section>}
        {ambulance && !job && !ready && (
          <section>
            <h2>{text.setup}</h2>
            <DriverSetup text={text} ambulance={ambulance} hospitalName={own?.hospitalName} steps={steps} location={location} realOnly={realOnly} hasTracker={own?.hasTracker} />
          </section>
        )}
        {(job || ready) && (
          <section>
            <h2>{text.currentJob}</h2>
            {job ? <DriverJob text={text} job={job} ambulance={ambulance} stale={stale} realOnly={realOnly} steps={{ ...kept, add: (item) => queue.current.add(item) }} siren={siren} soundReady={soundReady} dispatchPhone={contact.dispatchPhone} trip={trip} /> : <FoundPatient text={text} />}
          </section>
        )}
        {!job && duty}
      </main>
      <section className={`map-area${location.picking ? ' picking' : ''}${stale ? ' stale' : ''}`}>
        <div className="map" ref={mapElement} aria-label={text.map} />
        {location.picking ? (
          <div className="map-hint" lang={language}>
            <span role="status">{text.tapNow}</span>
            <button type="button" onClick={location.stopPicking}>{text.cancel}</button>
          </div>
        ) : stale && <p className="map-hint" lang={language}>{text.lastKnown}</p>}
      </section>
      <aside className="panel" lang={language}>
        {job && duty}
        {ambulance && (
          <section>
            <h2>{text.yourAmbulance}</h2>
            <p className="clock">{ambulance.code}</p>
            {!stale && <p>{ambulance.atRed ? text.waitingAtRed : (!job && ['NEW', 'OFF'].includes(ambulance.duty) && text.offDuty) || text.statuses[ambulance.status]}</p>}
            <label className="toggle">
              <input type="checkbox" checked={following} onChange={(event) => follow(event.target.checked)} />
              {text.keepMap}
            </label>
          </section>
        )}
        {job && languages}
        <section><p className="muted">{realOnly ? text.notEmergency : text.simulation}</p></section>
      </aside>
    </div>
  );
}
