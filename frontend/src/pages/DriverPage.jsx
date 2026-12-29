import { useEffect, useRef, useState } from 'react';
import { openSocket } from '../api/socket.js';
import TripSteps from '../components/TripSteps.jsx';
import { LANGUAGES, readLanguage, saveLanguage, TEXTS } from '../driverText.js';
import { formatDuration } from '../labels.js';
import { createCityMap } from '../map/cityMap.js';

/** The server sends drivers only their own data, so this page shows whatever arrives. */
export default function DriverPage({ onConnection }) {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const [ambulance, setAmbulance] = useState(null);
  const [job, setJob] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [following, setFollowing] = useState(true);
  const [language, setLanguage] = useState(readLanguage);
  const text = TEXTS[language];

  const followingNow = useRef(true); // the socket handler below is created only once
  useEffect(() => { followingNow.current = following; }, [following]);

  useEffect(() => {
    const map = createCityMap(mapElement.current, { onClick: () => {}, onFollowEnd: () => setFollowing(false) });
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

  function follow(on) {
    setFollowing(on);
    cityMap.current.follow(on ? ambulance.id : null);
  }

  return (
    <div className="layout">
      <main className="map-area"><div className="map" ref={mapElement} aria-label={text.map} /></main>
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
              <p>{ambulance.atRed ? text.waitingAtRed : text.statuses[ambulance.status]}</p>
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
        <section>
          <h2>{text.currentJob}</h2>
          {job ? (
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
          ) : (
            <p className="muted">{text.noJob}</p>
          )}
        </section>
      </aside>
    </div>
  );
}
