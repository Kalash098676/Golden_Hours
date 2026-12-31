import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import CorridorPanel from '../components/CorridorPanel.jsx';
import CoveragePanel from '../components/CoveragePanel.jsx';
import EmergencyList from '../components/EmergencyList.jsx';
import FleetList from '../components/FleetList.jsx';
import Logo from '../components/Logo.jsx';
import ThemeButton from '../components/ThemeButton.jsx';
import LiveNumbers from '../components/LiveNumbers.jsx';
import MapForm from '../components/MapForm.jsx';
import MapLegend from '../components/MapLegend.jsx';
import MapTools from '../components/MapTools.jsx';
import RouteCard from '../components/RouteCard.jsx';
import MoveSuggestion from '../components/MoveSuggestion.jsx';
import Notices from '../components/Notices.jsx';
import SimControls from '../components/SimControls.jsx';
import StoryCaption from '../components/StoryCaption.jsx';
import StoryResult from '../components/StoryResult.jsx';
import Tabs from '../components/Tabs.jsx';
import TrafficPanel from '../components/TrafficPanel.jsx';
import { openLocalSim } from '../demo/client.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useCoverage } from '../hooks/useCoverage.js';
import { useExpectedCalls } from '../hooks/useExpectedCalls.js';
import { useMapLayers } from '../hooks/useMapLayers.js';
import { SEVERITIES, TYPES } from '../labels.js';
import { updateMap } from '../map/applyMessage.js';
import { createTripWatcher } from '../map/autoView.js';
import { createCityMap } from '../map/cityMap.js';
import { fixedPlaces } from '../map/places.js';
import { CONGESTION_FIELDS, EMERGENCY_FIELDS } from '../mapFields.js';
import { initialState, liveReducer } from '../state/liveState.js';

const CAPTION_SPACE = 190; // the caption covers this much of the map's bottom
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** The whole simulation in the visitor's browser: no login, server or database. */
export default function DemoPage() {
  const mapElement = useRef(null);
  const cityMap = useRef(null);
  const sim = useRef(null);
  const handleMapClick = useRef(null);
  const handleAmbulance = useRef(null);
  const [live, dispatch] = useReducer(liveReducer, initialState);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'failed'
  // 'welcome' (first choice) | 'explore' | 'story' | 'result'
  const [view, setView] = useState('welcome');
  const [beats, setBeats] = useState([]);
  const [storyPaused, setStoryPaused] = useState(false);
  const [result, setResult] = useState(null);
  const viewNow = useRef(view); // for messages, which arrive outside of a render
  viewNow.current = view;
  const [junctions, setJunctions] = useState([]);
  const [city, setCity] = useState(null); // for the search
  const [mode, setMode] = useState('emergency'); // what a click on the map adds
  const [correcting, setCorrecting] = useState(null); // id of the call whose place was wrong
  const [place, setPlace] = useState(null);
  const [followed, setFollowed] = useState(null);
  const [showTraffic, setShowTraffic] = useState(false);
  const { error, setError, attempt } = useAttempt();
  const exploring = view === 'explore';
  const disabled = status !== 'ready';

  useEffect(() => {
    // Phones show the area a little smaller, so that the whole route fits.
    const map = createCityMap(mapElement.current, {
      onClick: (position) => handleMapClick.current(position),
      onFollowEnd: () => setFollowed(null),
      onAmbulance: (id) => handleAmbulance.current(id),
      overview: true,
      zoom: window.innerWidth < 760 ? 14 : 15,
      drawn: true,
      calm: true,
    });
    cityMap.current = map;
    const newTrip = createTripWatcher();
    sim.current = openLocalSim({
      onFail: () => setStatus('failed'),
      onMessage(message) {
        const { type, payload } = message;
        if (type === 'city') {
          map.setNetwork(payload.network);
          map.setHospitals(payload.hospitals);
          setJunctions(payload.network.junctions);
          setCity({ ...payload.network, places: fixedPlaces(payload.network, payload.hospitals) });
          setStatus('ready');
        } else if (type === 'story.beat') {
          setBeats((old) => [...old, payload]);
          map.showPoints(payload.points, CAPTION_SPACE);
        } else if (type === 'story.finished') {
          sim.current.send('story.replay').catch(() => setStatus('failed'));
        } else if (type === 'replay.finished') {
          setResult(payload);
          setView('result');
        } else {
          updateMap(map, message);
          dispatch(message);
          const trip = newTrip(message);
          if (type === 'snapshot') map.showCity(viewNow.current === 'story' ? CAPTION_SPACE : 0);
          else if (trip && viewNow.current === 'explore') map.showTrip(trip);
        }
      },
    });
    return () => {
      sim.current.close();
      map.destroy();
    };
  }, []);

  const showRoutes = useCallback((options) => cityMap.current?.setRouteOptions(options), []);
  const calls = useMemo(() => ({
    getOptions: (id) => sim.current.send('assignmentOptions', { id }),
    assign: (id, change) => sim.current.send('assignAmbulance', { id, ...change }),
    getRoutes: (id) => sim.current.send('routeOptions', { id }),
    chooseRoute: (id, via) => sim.current.send('chooseRoute', { id, via }),
    cancel: (id, reason) => sim.current.send('cancelEmergency', { id, reason }),
  }), []);
  const loadCoverage = useCallback(() => sim.current.send('coverage'), []);
  const coverage = useCoverage({ live, cityMap, load: loadCoverage, active: exploring && status === 'ready', setError });
  const loadExpected = useCallback(() => sim.current.send('expectedCalls'), []);
  const expected = useExpectedCalls({ live, cityMap, load: loadExpected, active: exploring && status === 'ready', setError });
  const layers = useMapLayers(cityMap);
  const send = (command, payload) => attempt(() => sim.current.send(command, payload));

  useEffect(() => { cityMap.current.setPin(place); }, [place]);
  useEffect(() => {
    // Check the place first, so nobody fills in a form for a spot without roads.
    handleAmbulance.current = (id) => exploring && follow(id);
    handleMapClick.current = async (position) => {
      if (!exploring || disabled) return;
      setPlace((await send('checkPlace', { position })) ? position : null);
    };
  });

  const hour = Math.floor((live.sim?.clockSeconds ?? 0) / 3600);
  const dayType = live.sim?.dayType;
  useEffect(() => {
    if (!showTraffic) return undefined;
    let current = true; // ignore this answer if a newer request has started
    sim.current.send('trafficLevels')
      .then((levels) => current && cityMap.current.setTraffic(levels))
      .catch((loadError) => current && setError(loadError.message));
    return () => { current = false; };
  }, [showTraffic, hour, dayType, live.congestion, setError]);

  function toggleTraffic(visible) {
    setShowTraffic(visible);
    if (visible) coverage.setView('off'); // both colour the roads
    if (!visible) cityMap.current.setTraffic(null);
  }

  function clearPage() {
    setError('');
    toggleTraffic(false);
    coverage.setView('off');
    expected.setShown(false);
    layers.showAll(); // the story needs everything
    setMode('emergency');
    setPlace(null);
    setFollowed(null);
    cityMap.current.follow(null);
    dispatch({ type: 'restarted' });
  }

  function startStory() {
    clearPage();
    setBeats([]);
    setResult(null);
    setStoryPaused(false);
    setView('story');
    send('story.start');
  }

  function explore() {
    clearPage();
    setView('explore'); // a plain map first: coverage colours every road
    send('reset');
  }

  function pauseStory() {
    setStoryPaused(!storyPaused);
    send('story.pause', { paused: !storyPaused });
  }

  async function submitPlace(details) {
    if (mode === 'correct') {
      if (await send('correctPlace', { id: correcting, position: place })) changeMode('emergency');
      return;
    }
    const command = mode === 'congestion' ? 'addCongestion' : 'createEmergency';
    if (await send(command, { ...details, position: place })) changeMode('emergency');
  }

  function changeMode(next) {
    setMode(next);
    setPlace(null);
  }

  function follow(id) {
    const next = id === followed ? null : id;
    setFollowed(next);
    cityMap.current.follow(next);
  }
  function leave() {
    setFollowed(null);
    cityMap.current.follow(null);
  }
  const followedAmbulance = live.ambulances.find(({ id }) => id === followed);

  const removeNotice = useCallback((id) => dispatch({ type: 'notice.expired', payload: id }), []);
  function showCoverage(view) {
    if (view !== 'off') toggleTraffic(false);
    coverage.setView(view);
  }

  const moveAmbulance = ({ ambulanceId: id, nodeId }) => send('repositionAmbulance', { id, nodeId });
  const change = (changes) => send('updateSimulation', changes);
  let hint = '';
  if (exploring && !place) {
    if (mode === 'correct') hint = 'Click the right place of the patient';
    else if (mode === 'congestion') hint = 'Click the map where traffic should slow down';
    else if (live.emergencies.length === 0) hint = 'Click the map where the patient is';
  }

  return (
    <div className={`shell demo demo-${view}`}>
      <header className="topbar">
        <Logo />
        <span className="muted demo-note">Simulated city, running in your browser</span>
        <div className="account"><ThemeButton /><a href="#/login">Log in</a></div>
      </header>

      <div className="layout">
        <main className="map-area">
          <div className="map" ref={mapElement} aria-label="Map of the simulated city" />
          {error && <p className="error map-error" role="alert">{error}</p>}
          {hint && !error && (
            <div className="map-hint" role="status">
              {hint}
              {mode !== 'emergency' && <button type="button" onClick={() => changeMode('emergency')}>Cancel</button>}
            </div>
          )}
          {exploring && <MapTools cityMap={cityMap} city={city} ambulances={live.ambulances} emergencies={live.emergencies} onAmbulance={(id) => { if (id !== followed) follow(id); }} onLeave={leave} />}
          {exploring && <Notices notices={live.notices} onExpire={removeNotice} />}
          {exploring && <MapLegend layers={layers} expected={expected} />}
          {exploring && followedAmbulance && !place && (
          <RouteCard ambulance={followedAmbulance} emergencies={live.emergencies} junctions={junctions} onClose={() => follow(null)} city={city} />
        )}
          {place && (
            <MapForm
              key={mode}
              title={{ congestion: 'Add a traffic jam', correct: 'Correct the location' }[mode] ?? 'New emergency'}
              fields={{ congestion: CONGESTION_FIELDS, correct: [] }[mode] ?? EMERGENCY_FIELDS}
              submitLabel={{ congestion: 'Slow traffic here', correct: 'Move the call here' }[mode] ?? 'Send ambulance'}
              disabled={disabled}
              onSubmit={submitPlace}
              onCancel={() => changeMode('emergency')}
            />
          )}

          {view === 'welcome' && (
            <div className="demo-card" role="status">
              {status === 'failed' ? (
                <>
                  <h1>The demo could not start</h1>
                  <p>The road data did not load. Check your connection and try again.</p>
                  <div className="buttons"><button type="button" className="primary" onClick={() => window.location.reload()}>Try again</button></div>
                </>
              ) : (
                <>
                  <h1>Watch one emergency, or run the city yourself</h1>
                  <p>Real roads of Indiranagar, Bengaluru. The traffic, ambulances and patients are simulated.</p>
                  <div className="buttons">
                    <button type="button" className="primary" disabled={disabled} onClick={startStory}>Play the story</button>
                    <button type="button" disabled={disabled} onClick={explore}>Explore on my own</button>
                  </div>
                  {disabled && <p className="muted">Loading the city…</p>}
                </>
              )}
            </div>
          )}
          {view === 'story' && (
            <StoryCaption beats={beats} paused={storyPaused} onPause={pauseStory} onLeave={explore} />
          )}
          {view === 'result' && <StoryResult result={result} onAgain={startStory} onExplore={explore} />}
        </main>

        <aside className="panel">
          {exploring ? (
            <>
              <SimControls canAdmin sim={live.sim} disabled={disabled} onChange={change} />
              <LiveNumbers ambulances={live.ambulances} emergencies={live.emergencies} />
              <section className="demo-actions">
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={live.sim?.corridorEnabled ?? false}
                    disabled={disabled}
                    onChange={(event) => change({ corridorEnabled: event.target.checked })}
                  />
                  Green corridor
                </label>
                <div className="buttons">
                  <button type="button" disabled={disabled} aria-pressed={mode === 'congestion'} onClick={() => changeMode(mode === 'congestion' ? 'emergency' : 'congestion')}>Add a traffic jam</button>
                  <button type="button" disabled={disabled} onClick={explore}>Reset</button>
                  <button type="button" disabled={disabled} onClick={startStory}>Play the story</button>
                </div>
              </section>
              <Tabs
                label="Simulation details"
                tabs={[
                  {
                    key: 'coverage',
                    label: 'Coverage',
                    content: <CoveragePanel data={coverage.data} view={coverage.view} disabled={disabled} onView={showCoverage} autoMove={live.sim?.autoMove} onAutoMove={(autoMove) => change({ autoMove })} />,
                  },
                  {
                    key: 'dispatch',
                    label: 'Dispatch',
                    count: live.emergencies.length,
                    content: (
                      <>
                        <EmergencyList
                          calls={calls}
                          onRoutes={showRoutes}
                          onCorrect={(id) => { changeMode('correct'); setCorrecting(id); }}
                          emergencies={live.emergencies}
                          finished={live.finished}
                          ambulances={live.ambulances}
                          disabled={disabled}
                          onShow={(position) => { cityMap.current.follow(null); setFollowed(null); cityMap.current.showPlace(position); }}
                          onAdd={() => { changeMode('emergency'); setPlace(cityMap.current.getCenter()); }}
                          onAddRandom={() => send('createEmergency', {
                            type: pick(Object.keys(TYPES)), severity: Number(pick(Object.keys(SEVERITIES))), position: pick(junctions).position,
                          })}
                        />
                        <MoveSuggestion suggestion={coverage.data?.suggestion} disabled={disabled} onMove={moveAmbulance} />
                        <FleetList ambulances={live.ambulances} followed={followed} onFollow={follow} />
                      </>
                    ),
                  },
                  {
                    key: 'signals',
                    label: 'Signals',
                    count: live.decisions.length,
                    content: <CorridorPanel ambulances={live.ambulances} junctions={junctions} canAdmin sim={live.sim} decisions={live.decisions} disabled={disabled} onChange={change} />,
                  },
                  {
                    key: 'traffic',
                    label: 'Traffic',
                    count: live.congestion.length,
                    content: (
                      <TrafficPanel
                        canAdmin
                        sim={live.sim}
                        congestion={live.congestion}
                        disabled={disabled}
                        showTraffic={showTraffic}
                        choosing={mode === 'congestion'}
                        onShowTraffic={toggleTraffic}
                        onChangeClock={change}
                        onChoose={() => changeMode(mode === 'congestion' ? 'emergency' : 'congestion')}
                        onRemove={(id) => send('removeCongestion', { id })}
                      />
                    ),
                  },
                ]}
              />
            </>
          ) : (
            <section>
              <h2>What happens in the story</h2>
              {beats.length === 0 ? (
                <p className="muted">A cardiac call, a traffic jam and a second ambulance that needs the same junction. Then the same call again, with better waiting spots. Each decision is listed here as the simulation makes it.</p>
              ) : (
                <ol className="beats">
                  {beats.map(({ key, title, why }) => <li key={key}><strong>{title}</strong><span className="muted">{why}</span></li>)}
                </ol>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
