import { useEffect, useReducer, useRef, useState } from 'react';
import {
  addCongestion, compareRoutes, createEmergency, getFinishedEmergencies, getHospitals, getNetwork,
  getSignalDecisions, getTrafficLevels, removeCongestion, updateSimulation,
} from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import CorridorPanel from '../components/CorridorPanel.jsx';
import EmergencyList from '../components/EmergencyList.jsx';
import FleetList from '../components/FleetList.jsx';
import MapForm from '../components/MapForm.jsx';
import RouteCompare from '../components/RouteCompare.jsx';
import SimControls from '../components/SimControls.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import TrafficPanel from '../components/TrafficPanel.jsx';
import { SEVERITIES, TYPES } from '../labels.js';
import { createCityMap } from '../map/cityMap.js';
import { initialState, liveReducer } from '../state/liveState.js';

const EMERGENCY_FIELDS = [
  { name: 'type', label: 'Type', options: Object.entries(TYPES) },
  { name: 'severity', label: 'Severity', options: Object.entries(SEVERITIES).map(([value, text]) => [Number(value), text]) },
];
const CONGESTION_FIELDS = [
  { name: 'multiplier', label: 'Slowdown', options: [[3, '3x slower'], [2, '2x slower'], [6, '6x slower'], [10, '10x slower']] },
  { name: 'radiusMeters', label: 'Radius', options: [[150, '150 m'], [80, '80 m'], [300, '300 m']] },
  { name: 'durationMinutes', label: 'Lasts for', options: [[15, '15 minutes'], [5, '5 minutes'], [60, '1 hour']], wide: true },
];

/** Passes a server message to the map. React state is updated separately. */
function updateMap(map, { type, payload }) {
  if (type === 'snapshot') {
    map.applySnapshot(payload);
    map.setCongestion(payload.congestion);
  }
  else if (type === 'state') map.applyState(payload);
  else if (type === 'route.updated') map.setRoute(payload.ambulanceId, payload.route);
  else if (type === 'emergency.updated') map.setEmergency(payload);
  else if (type === 'traffic.updated') map.setCongestion(payload.congestion);
  else if (type === 'hospital.updated') map.setFreeBeds(payload.id, payload.freeBeds);
}

export default function LivePage() {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const handleMapClick = useRef(null);
  const [live, dispatch] = useReducer(liveReducer, initialState);
  const [connection, setConnection] = useState('connecting');
  const [city, setCity] = useState(null);
  const [showRoads, setShowRoads] = useState(false);
  const [error, setError] = useState('');
  // What a click on the map does: 'emergency' | 'congestion' | 'compare'
  const [mode, setMode] = useState('emergency');
  const [place, setPlace] = useState(null); // the clicked place, while its form is open
  const [comparePoints, setComparePoints] = useState([]);
  const [showTraffic, setShowTraffic] = useState(false);
  const [comparison, setComparison] = useState(null);
  const offline = connection !== 'live' || !live.sim;

  useEffect(() => {
    // The map is created once, so its click handler looks up the latest function.
    const map = createCityMap(mapElement.current, { onClick: (position) => handleMapClick.current(position) });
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
        setCity({ nodes: network.nodeCount, edges: network.edgeCount, junctions: network.junctions.length });
        setError('');
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    async function loadHistory() {
      try {
        const [finished, decisions] = await Promise.all([getFinishedEmergencies(), getSignalDecisions()]);
        if (active) dispatch({ type: 'history.loaded', payload: { finished, decisions } });
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    const closeSocket = openSocket({
      onStatus: setConnection,
      onMessage(message) {
        updateMap(map, message);
        dispatch(message);
        if (message.type !== 'snapshot') return;
        loadHistory();
        // Also covers the case where the page was opened before the server.
        if (!cityLoaded) loadCity();
      },
    });

    return () => {
      active = false;
      closeSocket();
      map.destroy();
    };
  }, []);

  useEffect(() => { cityMap.current.setPin(place); }, [place]);
  useEffect(() => {
    cityMap.current.setComparison(comparePoints, comparison?.path);
  }, [comparePoints, comparison]);

  // Load traffic again when the hour, the day type or the congestion changes.
  const hour = Math.floor((live.sim?.clockSeconds ?? 0) / 3600);
  const dayType = live.sim?.dayType;
  useEffect(() => {
    if (!showTraffic) return undefined;
    let current = true; // ignore this answer if a newer request has started
    getTrafficLevels()
      .then((levels) => current && cityMap.current.setTraffic(levels))
      .catch((loadError) => current && setError(loadError.message));
    return () => { current = false; };
  }, [showTraffic, hour, dayType, live.congestion]);

  function toggleTraffic(visible) {
    setShowTraffic(visible);
    if (!visible) cityMap.current.setTraffic(null);
  }

  /** Runs a request and shows any problem. Returns null if it failed. */
  async function attempt(request) {
    try {
      const result = await request();
      setError('');
      return result ?? true;
    } catch (requestError) {
      setError(requestError.message);
      return null;
    }
  }

  async function chooseComparePoint(position) {
    if (comparePoints.length === 2) return;
    const points = [...comparePoints, position];
    setComparePoints(points);
    if (points.length < 2) return;
    const result = await attempt(() => compareRoutes(...points));
    if (result) setComparison(result);
    else setComparePoints([]); // let the user choose again
  }

  useEffect(() => {
    handleMapClick.current = (position) => {
      if (mode === 'compare') chooseComparePoint(position);
      else setPlace(position);
    };
  });

  function changeMode(next) {
    setMode(next);
    setPlace(null);
    setComparison(null);
    setComparePoints([]);
  }

  async function submitPlace(details) {
    // The result comes back over the socket, like for every other client.
    const send = mode === 'congestion' ? addCongestion : createEmergency;
    if (await attempt(() => send({ ...details, position: place }))) changeMode('emergency');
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

      <main className="map-area">
        <div className="map" ref={mapElement} aria-label="Live city map" />
        {place && (
          <MapForm
            key={mode}
            title={mode === 'congestion' ? 'Add congestion' : 'New emergency'}
            fields={mode === 'congestion' ? CONGESTION_FIELDS : EMERGENCY_FIELDS}
            submitLabel={mode === 'congestion' ? 'Slow traffic here' : 'Send ambulance'}
            disabled={offline}
            onSubmit={submitPlace}
            onCancel={() => changeMode('emergency')}
          />
        )}
      </main>

      <aside className="panel">
        {error && <p className="error" role="alert">{error}</p>}
        <SimControls sim={live.sim} disabled={offline} onChange={(changes) => attempt(() => updateSimulation(changes))} />
        <CorridorPanel
          sim={live.sim}
          decisions={live.decisions}
          disabled={offline}
          onChange={(changes) => attempt(() => updateSimulation(changes))}
        />
        <EmergencyList
          emergencies={live.emergencies}
          finished={live.finished}
          ambulances={live.ambulances}
          hospitals={live.hospitals}
          disabled={offline}
          onAdd={() => { changeMode('emergency'); setPlace(cityMap.current.getCenter()); }}
        />
        <FleetList ambulances={live.ambulances} onSelect={(id) => cityMap.current.focusAmbulance(id)} />
        <TrafficPanel
          sim={live.sim}
          congestion={live.congestion}
          disabled={offline}
          showTraffic={showTraffic}
          choosing={mode === 'congestion'}
          onShowTraffic={toggleTraffic}
          onChangeClock={(changes) => attempt(() => updateSimulation(changes))}
          onChoose={() => changeMode(mode === 'congestion' ? 'emergency' : 'congestion')}
          onRemove={(id) => attempt(() => removeCongestion(id))}
        />
        <RouteCompare
          points={mode === 'compare' ? comparePoints : null}
          result={comparison}
          disabled={offline}
          onStart={() => changeMode('compare')}
          onStop={() => changeMode('emergency')}
        />

        <section>
          <h2>Road network</h2>
          {city ? (
            <dl className="facts">
              <dt>Nodes</dt><dd>{city.nodes.toLocaleString()}</dd>
              <dt>Directed edges</dt><dd>{city.edges.toLocaleString()}</dd>
              <dt>Signal junctions</dt><dd>{city.junctions}</dd>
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
