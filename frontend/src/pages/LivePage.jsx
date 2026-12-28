import { useEffect, useRef, useState } from 'react';
import { getHospitals, getNetwork, updateSimulation } from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import FleetList from '../components/FleetList.jsx';
import SimControls from '../components/SimControls.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import { createCityMap } from '../map/cityMap.js';

export default function LivePage() {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const [connection, setConnection] = useState('connecting');
  const [sim, setSim] = useState(null);
  const [codes, setCodes] = useState({});
  const [city, setCity] = useState(null);
  const [showRoads, setShowRoads] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const map = createCityMap(mapElement.current);
    cityMap.current = map;
    let active = true;
    let cityLoaded = false;

    async function loadCity() {
      try {
        const [network, hospitals] = await Promise.all([getNetwork(), getHospitals()]);
        if (!active) return;
        map.setNetwork(network);
        map.setHospitals(hospitals);
        cityLoaded = true;
        setCity({ nodes: network.nodeCount, edges: network.edgeCount, signals: network.signals.length, hospitals: hospitals.length });
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    const closeSocket = openSocket({
      onStatus: setConnection,
      onMessage({ type, payload }) {
        if (type === 'snapshot') {
          map.applySnapshot(payload.ambulances);
          setCodes(Object.fromEntries(payload.ambulances.map(({ id, code }) => [id, code])));
          setSim(payload);
          // Also covers the case where the page was opened before the server.
          if (!cityLoaded) loadCity();
        } else if (type === 'state') {
          map.applyState(payload.ambulances);
          setSim(payload);
        }
      },
    });

    return () => {
      active = false;
      closeSocket();
      map.destroy();
    };
  }, []);

  async function changeSimulation(changes) {
    try {
      await updateSimulation(changes); // the new value comes back over the socket
      setError('');
    } catch (changeError) {
      setError(changeError.message);
    }
  }

  function toggleRoads(event) {
    setShowRoads(event.target.checked);
    cityMap.current.showRoads(event.target.checked);
  }

  return (
    <div className="layout">
      <header className="topbar">
        <h1>GoldenHour</h1>
        <p>Simulation of Indiranagar, Bengaluru</p>
        <StatusBadge connection={connection} />
      </header>

      <main className="map" ref={mapElement} aria-label="Live city map" />

      <aside className="panel">
        {error && <p className="error" role="alert">{error}</p>}
        <SimControls sim={sim} disabled={connection !== 'live'} onChange={changeSimulation} />
        <FleetList ambulances={sim?.ambulances ?? []} codes={codes} onSelect={(id) => cityMap.current.focusAmbulance(id)} />

        <section>
          <h2>Road network</h2>
          {city ? (
            <dl className="facts">
              <dt>Nodes</dt><dd>{city.nodes.toLocaleString()}</dd>
              <dt>Directed edges</dt><dd>{city.edges.toLocaleString()}</dd>
              <dt>Signal points</dt><dd>{city.signals}</dd>
              <dt>Hospitals</dt><dd>{city.hospitals}</dd>
            </dl>
          ) : (
            <p className="muted">Loading…</p>
          )}
          <label className="toggle">
            <input type="checkbox" checked={showRoads} onChange={toggleRoads} /> Show road graph
          </label>
        </section>
      </aside>
    </div>
  );
}
