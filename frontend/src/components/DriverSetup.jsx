import { useState } from 'react';
import { confirmAmbulance, setDuty } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import GpsInfo from './GpsInfo.jsx';

function Step({ number, title, done, active, text, children }) {
  return (
    <li className={done ? 'done' : undefined} aria-current={active ? 'step' : undefined}>
      <span className="step-mark" aria-hidden="true">{done ? '✓' : number}</span>
      <div>
        <h3>{title}{done && <span className="visually-hidden"> ({text.stepDone})</span>}</h3>
        {(done || active) && children}
      </div>
    </li>
  );
}

/** What a driver does before the first call: confirm the ambulance, set the location, go on duty. */
export default function DriverSetup({ text, ambulance, hospitalName, steps, location, realOnly = false, hasTracker = false }) {
  const { confirmed, located } = steps;
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  const run = async (request) => {
    setBusy(true);
    await attempt(request);
    setBusy(false);
  };

  return (
    <>
      <p>{text.setupIntro}</p>
      {(error || location.error) && <p className="error" role="alert">{text.notSaved} <span lang="en">{error || location.error}</span></p>}
      <ol className="setup">
        <Step number={1} title={text.stepAmbulance} done={confirmed} active={!confirmed} text={text}>
          <p><strong>{ambulance.code}</strong>, {hospitalName ?? text.noHospital}</p>
          {!confirmed && (
            <>
              <button type="button" className="primary" disabled={busy} onClick={() => run(confirmAmbulance)}>{text.isMine}</button>
              <p className="muted">{text.notMine}</p>
            </>
          )}
        </Step>
        <Step number={2} title={text.stepLocation} done={located} active={confirmed && !located} text={text}>
          {hasTracker ? <p>{located ? text.trackerActive : text.trackerLost}</p> : <LocationStep text={text} located={located} mode={ambulance.location} location={location} realOnly={realOnly} />}
        </Step>
        <Step number={3} title={text.stepDuty} done={false} active={located} text={text}>
          <p>{text.dutyInfo}</p>
          <button type="button" className="primary" disabled={busy} onClick={() => run(() => setDuty(true))}>{text.goOnDuty}</button>
        </Step>
      </ol>
    </>
  );
}

function LocationStep({ text, located, mode, location, realOnly }) {
  const [changing, setChanging] = useState(false);
  if (located && !changing) {
    return (
      <>
        {mode === 'GPS' ? <GpsInfo text={text} screenOn={location.screenOn} /> : <p>{text.demoActive}</p>}
        <button type="button" className="link" onClick={() => setChanging(true)}>{text.change}</button>
      </>
    );
  }
  const choose = (action) => async () => {
    await action();
    setChanging(false);
  };
  if (location.picking) {
    return (
      <>
        <p>{text.tapNow}</p>
        <button type="button" onClick={location.stopPicking}>{text.cancel}</button>
      </>
    );
  }
  if (location.sharing && !located) {
    return (
      <>
        <p role="status">{text.finding}</p>
        <button type="button" onClick={location.cancel}>{text.cancel}</button>
      </>
    );
  }
  return (
    <div className="location-choices">
      {location.problem && <p className="notice" role="alert">{text.locationProblems[location.problem]}</p>}
      <p className="muted">{text.consent} {text.gpsStops}</p>
      <button type="button" className={location.problem ? undefined : 'primary'} onClick={choose(location.share)}>{text.useGps}</button>
      {!realOnly && (
        <>
          <button type="button" className={location.problem && location.problem !== 'outside' ? 'primary' : undefined} onClick={choose(location.pick)}>{text.useMap}</button>
          <button type="button" className={location.problem === 'outside' ? 'primary' : undefined} onClick={choose(() => location.demo())}>{text.useDemo}</button>
          <p className="muted">{text.demoInfo}</p>
        </>
      )}
    </div>
  );
}
