import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  addCongestion, assignAmbulance, cancelEmergency, changeHospital, getHospitalOptions, closeTrip, compareRoutes, createEmergency, chooseRoute, enterAccepted, explainDecision, getAssignmentOptions, getCoverage, getExpectedCalls, getRouteOptions, getFinishedEmergencies, getHospitals, getInterrupted, getNetwork, getPhones,
  correctPlace, erasePatientPlace, getPatientPlace, getSignalDecisions, getSignalPriority, getTrafficLevels, removeCongestion, repositionAmbulance, updateSimulation,
} from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import CorridorPanel from '../components/CorridorPanel.jsx';
import CoveragePanel from '../components/CoveragePanel.jsx';
import EmergencyList from '../components/EmergencyList.jsx';
import CrewDuty from '../components/CrewDuty.jsx';
import FleetList from '../components/FleetList.jsx';
import LiveNumbers from '../components/LiveNumbers.jsx';
import MissedCall from '../components/MissedCall.jsx';
import MapForm from '../components/MapForm.jsx';
import MapLegend from '../components/MapLegend.jsx';
import MapTools from '../components/MapTools.jsx';
import RouteCard from '../components/RouteCard.jsx';
import NearbyCalls from '../components/NearbyCalls.jsx';
import MoveSuggestion from '../components/MoveSuggestion.jsx';
import Notices from '../components/Notices.jsx';
import PhonePanel from '../components/PhonePanel.jsx';
import RouteCompare from '../components/RouteCompare.jsx';
import SimControls from '../components/SimControls.jsx';
import Tabs from '../components/Tabs.jsx';
import TrafficPanel from '../components/TrafficPanel.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { useArea } from '../state/area.jsx';
import { useCoverage } from '../hooks/useCoverage.js';
import { useExpectedCalls } from '../hooks/useExpectedCalls.js';
import { useMapLayers } from '../hooks/useMapLayers.js';
import { SignalNote } from '../components/MapState.jsx';
import { SEVERITIES, TYPES } from '../labels.js';
import { updateMap } from '../map/applyMessage.js';
import { fixedPlaces } from '../map/places.js';
import { createCityMap } from '../map/cityMap.js';
import { CONGESTION_FIELDS, EMERGENCY_FIELDS, PLACE_FIELDS } from '../mapFields.js';
import { initialState, liveReducer } from '../state/liveState.js';

const CALLS = { getOptions: getAssignmentOptions, assign: assignAmbulance, accepted: enterAccepted, getRoutes: getRouteOptions, chooseRoute, cancel: cancelEmergency, close: closeTrip, explain: explainDecision, getHospitals: getHospitalOptions, changeHospital, getPatientPlace };
const ADMIN_CALLS = { ...CALLS, erasePatientPlace };
const DAY_MS = 86_400_000;
const AREA_ZOOM = 11; // far enough out for the largest area
const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default function LivePage({ user, onConnection }) {
  const canAdmin = user.role === 'admin';
  const area = useArea();
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const handleMapClick = useRef(null);
  const handleAmbulance = useRef(null);
  const [live, dispatch] = useReducer(liveReducer, initialState);
  const [connection, setConnection] = useState('connecting');
  const [city, setCity] = useState(null);
  const [hospitals, setHospitals] = useState([]);
  const [noTiles, setNoTiles] = useState(false);
  const [followed, setFollowed] = useState(null); // id of the ambulance the map stays on
  const [showRoads, setShowRoads] = useState(false);
  const { error, setError, attempt } = useAttempt();
  // What a click on the map does: 'emergency' | 'congestion' | 'compare' | 'correct'
  const [mode, setMode] = useState('emergency');
  const [place, setPlace] = useState(null); // the clicked place, while its form is open
  const [nearby, setNearby] = useState([]); // open calls close to the new one
  const request = useRef(null); // the key of the new call: a retry sends the same one, so it stays one call
  const [correcting, setCorrecting] = useState(null); // id of the call whose place was wrong
  const [comparePoints, setComparePoints] = useState([]);
  const [showTraffic, setShowTraffic] = useState(false);
  const [comparison, setComparison] = useState(null);
  const [phones, setPhones] = useState([]); // real phones that share their movement
  const ownHospital = Boolean(user.hospitalId); // this dispatcher sees only the calls of one hospital
  const realOnly = live.sim?.realOnly === true;
  const shadow = live.sim?.shadow === true; // people dispatch elsewhere, and this page only records it
  const offline = connection !== 'live' || !live.sim;
  const coverage = useCoverage({ live, cityMap, load: getCoverage, active: !offline && !ownHospital && area.hasPredictions, setError });
  const expected = useExpectedCalls({ live, cityMap, load: getExpectedCalls, active: !offline && !ownHospital && area.hasPredictions, setError });
  const layers = useMapLayers(cityMap);

  useEffect(() => {
    // The map is created once, so its click handler looks up the latest function.
    const map = createCityMap(mapElement.current, {
      centre: area.centre,
      minZoom: AREA_ZOOM,
      onClick: (position) => handleMapClick.current(position),
      onFollowEnd: () => setFollowed(null),
      onAmbulance: (id) => handleAmbulance.current(id),
      onTilesMissing: setNoTiles,
      overview: true,
      calm: true,
    });
    cityMap.current = map;
    let active = true;
    let networkLoaded = false;

    async function loadCity() {
      try {
        // Hospitals can change at any time, but the road network only together with "area.changed".
        const [list, network] = await Promise.all([getHospitals(), networkLoaded ? null : getNetwork()]);
        if (!active) return;
        map.setHospitals(list);
        setHospitals(list);
        if (!network) return;
        map.setNetwork(network);
        networkLoaded = true;
        setCity({ nodes: network.nodeCount, edges: network.edgeCount, junctions: network.junctions, roads: network.roads, streets: network.streets });
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    async function loadHistory() {
      try {
        const [finished, decisions, sharing, ended] = await Promise.all([getFinishedEmergencies(), ownHospital ? [] : getSignalDecisions(), ownHospital ? [] : getPhones(), getInterrupted()]);
        if (!active) return;
        dispatch({ type: 'history.loaded', payload: { finished, decisions, interrupted: ended.filter(({ createdAt }) => Date.now() - new Date(createdAt) < DAY_MS) } });
        setPhones(sharing);
        if (!ownHospital) dispatch({ type: 'priority.loaded', payload: await getSignalPriority() });
      } catch (loadError) {
        if (active) setError(loadError.message);
      }
    }

    const socket = openSocket({
      onStatus(status) {
        setConnection(status);
        onConnection(status);
      },
      onMessage(message) {
        if (message.type === 'phones.updated') {
          setPhones(message.payload.phones);
          return;
        }
        if (message.type === 'area.changed') { // the map was built again. A snapshot follows
          networkLoaded = false;
          return;
        }
        if (message.type === 'snapshot') {
          const real = message.payload.realOnly === true;
          map.setEstimates(real);
          if (real) map.setVisible('signals', false); // ours are simulated, so they are not shown next to real ambulances
        }
        updateMap(map, message);
        dispatch(message);
        // A snapshot arrives after every connection and every fleet change.
        if (message.type !== 'snapshot') return;
        loadHistory();
        loadCity();
      },
    });

    return () => {
      active = false;
      socket.close();
      map.destroy();
      onConnection(null);
    };
  }, [area.centre, onConnection, setError]);

  useEffect(() => { cityMap.current.setPin(place); }, [place]);
  useEffect(() => { cityMap.current.setPhones(phones); }, [phones]);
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
  }, [showTraffic, hour, dayType, live.congestion, setError]);

  function toggleTraffic(visible) {
    setShowTraffic(visible);
    if (visible) coverage.setView('off'); // both colour the roads
    if (!visible) cityMap.current.setTraffic(null);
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
    handleAmbulance.current = follow;
    handleMapClick.current = (position) => {
      if (mode === 'compare') chooseComparePoint(position);
      else {
        setPlace(position);
        setNearby([]); // the warning was about the other place
      }
    };
  });

  function changeMode(next) {
    setMode(next);
    setPlace(null);
    setNearby([]);
    request.current = null;
    setComparison(null);
    setComparePoints([]);
  }

  async function submitPlace(details) {
    if (mode === 'correct') {
      if (await attempt(() => correctPlace(correcting, { ...details, position: place }))) changeMode('emergency');
      return;
    }
    // The result comes back over the socket, like for every other client.
    const send = mode === 'congestion' ? addCongestion : createEmergency;
    const isRealCall = mode !== 'congestion' && realOnly;
    if (isRealCall) request.current ??= crypto.randomUUID();
    const done = await attempt(() => send({
      ...details, position: place, ...(isRealCall && { requestKey: request.current, evenIfNearby: nearby.length > 0 }),
    }).catch((failure) => {
      if (failure.nearby) {
        setNearby(failure.nearby); // the form shows it, next to the question what to do
        return false;
      }
      if (failure.code === 'KEY_USED') request.current = null; // the first try did arrive
      throw failure;
    }));
    if (done) changeMode('emergency');
  }

  function toggleRoads(event) {
    setShowRoads(event.target.checked);
    cityMap.current.showRoads(event.target.checked);
  }

  /** Handy for a quick look: a random patient at a random junction. */
  function addRandomEmergency() {
    attempt(() => createEmergency({
      type: pick(Object.keys(TYPES)), severity: Number(pick(Object.keys(SEVERITIES))), position: city.junctions.length > 0 ? pick(city.junctions).position : pick(city.roads)[0],
    }));
  }

  function follow(id) {
    const next = id === followed ? null : id;
    setFollowed(next);
    cityMap.current.follow(next);
  }
  const mapCity = useMemo(() => city && { ...city, places: fixedPlaces(city, hospitals) }, [city, hospitals]);
  function leave() {
    setFollowed(null);
    cityMap.current.follow(null);
  }
  const followedAmbulance = live.ambulances.find(({ id }) => id === followed);

  const showRoutes = useCallback((options) => cityMap.current?.setRouteOptions(options), []);
  const removeNotice = useCallback((id) => dispatch({ type: 'notice.expired', payload: id }), []);
  function showCoverage(view) {
    if (view !== 'off') toggleTraffic(false);
    coverage.setView(view);
  }

  const moveAmbulance = ({ ambulanceId: id, nodeId }) => attempt(() => repositionAmbulance(id, nodeId));
  const change = (changes) => attempt(() => updateSimulation(changes));
  const hint = place ? '' : {
    emergency: live.sim && live.emergencies.length === 0 ? 'Click the map where the patient is' : '',
    congestion: 'Click the map where traffic should slow down',
    correct: 'Click the right place of the patient',
    compare: ['Click the start of the route', 'Now click the end'][comparePoints.length] ?? '',
  }[mode];

  return (
    <div className="layout">
      <main className="map-area">
        <div className="map" ref={mapElement} aria-label="Live city map" />
        <MapTools cityMap={cityMap} city={mapCity} ambulances={live.ambulances} emergencies={live.emergencies} onAmbulance={(id) => { if (id !== followed) follow(id); }} onLeave={leave} />
        {noTiles && <p className="map-note no-tiles" role="status">The background map does not load. You see our own roads instead. Ambulances and patients are still right.</p>}
        {hint && (
          <div className="map-hint" role="status">
            {hint}
            {mode !== 'emergency' && <button type="button" onClick={() => changeMode('emergency')}>Cancel</button>}
          </div>
        )}
        {live.sim?.savingLate && !offline && (
          <p className="map-warning" role="alert">
            <strong>Calls are not being saved.</strong> The database does not answer. {!shadow && 'Ambulances still get their calls, but a'}{shadow && 'A'} restart
            could lose them. {realOnly ? 'Use the paper process until this message is gone.' : 'Write down the open calls.'}
          </p>
        )}
        <Notices notices={live.notices} onExpire={removeNotice} />
        <MapLegend layers={layers} expected={ownHospital || !area.hasPredictions ? null : expected} realOnly={realOnly} hasBackground />
        {followedAmbulance && !place && (
          <RouteCard ambulance={followedAmbulance} emergencies={live.emergencies} junctions={city?.junctions ?? []} onClose={() => follow(null)} realOnly={realOnly} city={city} requests={live.priority.requests} trip={live.trips.find(({ ambulanceId }) => ambulanceId === followed)} />
        )}
        {place && (
          <MapForm
            key={mode}
            title={{ congestion: 'Add congestion', correct: 'Correct the location' }[mode] ?? 'New emergency'}
            fields={mode === 'congestion' ? CONGESTION_FIELDS : mode === 'correct' ? (realOnly ? PLACE_FIELDS : []) : realOnly ? [...EMERGENCY_FIELDS, ...PLACE_FIELDS] : EMERGENCY_FIELDS}
            submitLabel={mode === 'congestion' ? 'Slow traffic here' : mode === 'correct' ? 'Move the call here' : nearby.length > 0 ? (shadow ? 'It is another patient, record' : 'It is another patient, send') : shadow ? 'Record call' : 'Send ambulance'}
            warning={mode === 'correct' ? <p className="muted">{realOnly ? 'Leave the address empty to keep the old one. Phone the crew too.' : 'An ambulance on its way gets a new route.'}</p> : nearby.length > 0 && <NearbyCalls calls={nearby} />}
            disabled={offline}
            onSubmit={submitPlace}
            onCancel={() => changeMode('emergency')}
          />
        )}
      </main>

      <aside className="panel">
        {error && <p className="error" role="alert">{error}</p>}
        {shadow && <p className="notice"><strong>Shadow mode: GoldenHour only watches.</strong> Dispatch as usual. No crew and no hospital hears anything from here. Record each call and what you decided.</p>}
        <SimControls canAdmin={canAdmin} sim={live.sim} disabled={offline} onChange={change} />
        <LiveNumbers shadow={shadow} ambulances={live.ambulances} emergencies={live.emergencies} />
        <Tabs
          label="Simulation details"
          tabs={[
            {
              key: 'dispatch',
              label: 'Dispatch',
              count: live.emergencies.length,
              content: (
                <>
                  <EmergencyList
                    calls={canAdmin ? ADMIN_CALLS : CALLS}
                    onRoutes={showRoutes}
                    onCorrect={(id) => { changeMode('correct'); setCorrecting(id); }}
                    emergencies={live.emergencies}
                    finished={live.finished}
                    interrupted={live.interrupted}
                    ambulances={live.ambulances}
                    disabled={offline}
                    onShow={(position) => { leave(); cityMap.current.showPlace(position); }}
                    onAdd={() => { changeMode('emergency'); setPlace(cityMap.current.getCenter()); }}
                    onAddRandom={realOnly ? undefined : city && addRandomEmergency}
                    realOnly={realOnly}
                    shadow={shadow}
                  />
                  {shadow && <MissedCall disabled={offline} />}
                  {/* It follows made-up calls, so it is no advice for real ambulances. */}
                  {!realOnly && !ownHospital && area.hasPredictions && <MoveSuggestion suggestion={coverage.data?.suggestion} disabled={offline} onMove={moveAmbulance} />}
                  <FleetList ambulances={live.ambulances} followed={followed} onFollow={follow} realOnly={realOnly} />
                  {realOnly && <CrewDuty disabled={offline} />}
                  {!ownHospital && <PhonePanel phones={phones} disabled={offline} onShow={(position) => cityMap.current.showPlace(position)} />}
                </>
              ),
            },
            ...(realOnly ? [] : [{
              key: 'signals',
              label: 'Signals',
              content: <CorridorPanel ambulances={live.ambulances} junctions={city?.junctions ?? []} canAdmin={canAdmin} sim={live.sim} decisions={live.decisions} priority={live.priority} disabled={offline} onChange={change} />,
            }]),
            {
              key: 'traffic',
              label: 'Traffic',
              count: live.congestion.length,
              content: (
                <TrafficPanel
                  canAdmin={canAdmin}
                  sim={live.sim}
                  congestion={live.congestion}
                  disabled={offline}
                  showTraffic={showTraffic}
                  choosing={mode === 'congestion'}
                  onShowTraffic={toggleTraffic}
                  onChangeClock={change}
                  onChoose={() => changeMode(mode === 'congestion' ? 'emergency' : 'congestion')}
                  onRemove={(id) => attempt(() => removeCongestion(id))}
                />
              ),
            },
            {
              key: 'coverage',
              label: 'Coverage',
              content: <CoveragePanel data={coverage.data} view={coverage.view} disabled={offline} onView={showCoverage} autoMove={live.sim?.autoMove} onAutoMove={canAdmin ? (autoMove) => change({ autoMove }) : undefined} />,
            },
            {
              key: 'routes',
              label: 'Routes',
              content: (
                <>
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
                        <dt>Signal junctions</dt><dd>{city.junctions.length}</dd>
                      </dl>
                    ) : (
                      <p className="muted">Loading…</p>
                    )}
                    {area.signalCount !== null && !realOnly && <p className="muted"><SignalNote count={area.signalCount} /></p>}
                    {!area.hasPredictions && <p className="muted">This area has no traffic predictions yet. Times are estimated from the speed limits, without live traffic.</p>}
                    <label className="toggle">
                      <input type="checkbox" checked={showRoads} onChange={toggleRoads} /> Show road graph
                    </label>
                  </section>
                </>
              ),
            },
          ].filter(({ key }) => (!ownHospital || key === 'dispatch') && (key !== 'coverage' || area.hasPredictions))}
        />
      </aside>
    </div>
  );
}
