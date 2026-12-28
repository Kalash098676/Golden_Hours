import { useEffect, useRef, useState } from 'react';
import { openSocket } from '../api/socket.js';
import { formatDuration, SEVERITIES, STATUSES, TYPES } from '../labels.js';
import { createCityMap } from '../map/cityMap.js';

/** The server sends drivers only their own data, so this page shows whatever arrives. */
export default function DriverPage({ onConnection }) {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const [ambulance, setAmbulance] = useState(null);
  const [job, setJob] = useState(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const map = createCityMap(mapElement.current, { onClick: () => {} });
    cityMap.current = map;
    const socket = openSocket({
      onStatus: onConnection,
      onMessage({ type, payload }) {
        if (type === 'snapshot') {
          map.applySnapshot(payload);
          setAmbulance(payload.ambulances[0] ?? null);
          setJob(payload.emergencies[0] ?? null);
          setLoaded(true);
          if (payload.ambulances[0]) map.focusAmbulance(payload.ambulances[0].id, 16);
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
          <button type="button" className="spaced" disabled={!ambulance} onClick={() => cityMap.current.focusAmbulance(ambulance.id, 16)}>Centre map</button>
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
                <span>{STATUSES[job.status]}</span>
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
