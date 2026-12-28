import { useEffect, useRef, useState } from 'react';
import { openSocket } from '../api/socket.js';
import TripSteps from '../components/TripSteps.jsx';
import { formatDuration, SEVERITIES, STATUSES, TYPES } from '../labels.js';
import { createCityMap } from '../map/cityMap.js';

/** The server sends drivers only their own data, so this page shows whatever arrives. */
export default function DriverPage({ onConnection }) {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const [ambulance, setAmbulance] = useState(null);
  const [job, setJob] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [following, setFollowing] = useState(true);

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
      <main className="map-area"><div className="map" ref={mapElement} aria-label="Map of your route" /></main>
      <aside className="panel">
        <section>
          <h2>Your ambulance</h2>
          {ambulance ? (
            <>
              <p className="clock">{ambulance.code}</p>
              <p>{ambulance.atRed ? 'Waiting at red' : STATUSES[ambulance.status]}</p>
              {ambulance.etaSeconds != null && (
                <p className="muted">Arriving in {formatDuration(ambulance.etaSeconds)}, at {ambulance.speedKmh} km/h</p>
              )}
            </>
          ) : (
            <p className="muted">{loaded ? 'Your ambulance is out of service. Please contact an admin.' : 'Loading…'}</p>
          )}
          <label className="toggle">
            <input type="checkbox" checked={following} disabled={!ambulance} onChange={(event) => follow(event.target.checked)} />
            Keep the map on my ambulance
          </label>
        </section>
        <section>
          <h2>Current job</h2>
          {job ? (
            <ul className="cards">
              <li>
                <span className="card-title">
                  <strong>{TYPES[job.type]}</strong>
                  <span className={`severity severity-${job.severity}`}>{SEVERITIES[job.severity]}</span>
                </span>
                <TripSteps status={job.status} />
                <span className="muted">{job.hospitalName ?? 'Waiting for a suitable hospital bed'}</span>
              </li>
            </ul>
          ) : (
            <p className="muted">No job right now. A new one appears here by itself.</p>
          )}
        </section>
      </aside>
    </div>
  );
}
