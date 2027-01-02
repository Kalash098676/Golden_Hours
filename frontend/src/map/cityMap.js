// Everything Leaflet. React creates this once and then calls its methods, so
// 60 position changes per second never cause a React re-render.

import { tilesFrom } from './tiles.js';
import L from 'leaflet';
import { describeBeds, formatDuration, minutesOf } from '../labels.js';
import { DEFAULT_CENTRE } from './defaultArea.js';
import { arrowsAlong } from './arrows.js';
import { mayMoveMap } from './autoView.js';
import { groupNear } from './groups.js';
import { createMapTools } from './mapTools.js';
import { addSample, positionAt, RENDER_DELAY_MS } from './interpolation.js';
import { streetLabels } from './streets.js';


/** Builds an icon from text safely: names are never treated as HTML. */
function labelIcon(className, text, size) {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  return L.divIcon({ html: element, className: '', iconSize: size });
}

/** A short text below a symbol. It is drawn by the style, because the lists next to the map say the same. */
function withTag(icon, text) {
  icon.options.html.dataset.tag = text;
  return icon;
}

function popupText(title, lines) {
  const element = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = title;
  element.append(heading);
  for (const line of lines) {
    const row = document.createElement('div');
    row.textContent = line;
    element.append(row);
  }
  return element;
}

// Brown, because red, yellow and green are for signals, severity and free ambulances.
const TRAFFIC_STYLES = [
  { from: 1.25, weight: 1.5, opacity: 0.45 },
  { from: 1.6, weight: 3, opacity: 0.65 },
  { from: 2.2, weight: 5, opacity: 0.9 },
];
// One colour from light to dark, so the places with the longest drive stand out.
const COVERAGE_STYLES = [
  { color: '#a99bea', weight: 2 },
  { color: '#7a5fd6', weight: 3 },
  { color: '#42208f', weight: 4 },
];
// The drawn map: line widths grow with the zoom level, from 13 to 19.
const STREET_STYLES = [
  { main: false, color: '#d3dbe8', weights: [0.8, 1.1, 1.8, 3, 5, 8, 13] },
  { main: true, color: '#aebdd4', weights: [2, 3, 4.5, 7, 10, 15, 22] },
];
const FIRST_NAMES = 6; // longest roads, named earlier than the others
const FIRST_NAMES_ZOOM = 14;
const ALL_NAMES_ZOOM = 15;
const SEVERITY_MARKS = { 1: 'C', 2: 'S', 3: 'N' }; // letters, so colour is not the only sign
const SEVERITY_NAMES = { 1: 'Critical', 2: 'Serious', 3: 'Normal' };
const LIGHTS_ZOOM = 16; // from here on there is room for every light of a junction

const MISSING_TILES = 4; // so many pictures of the background in a row that did not load
const GROUP_PIXELS = 34; // about one marker wide
const FAR_ZOOM = 14; // from here outwards there is little space
const MANY_CALLS = 0.2; // per hour in one area; this and more has the strongest colour

const NEAR_SIGNAL_SECONDS = 15;
const METERS_PER_DEGREE = 111_320; // of latitude

const ambulancePopup = (code, location) => popupText(code, [
  location === 'GPS' || location === 'LOST' ? 'Moves with a phone or a GPS tracker' : 'Simulated ambulance',
]);

/**
 * @param {() => void} [options.onFollowEnd]  called when the user drags the map away from a followed ambulance
 * @param {(id: string) => void} [options.onAmbulance]  called for a click on an ambulance, instead of a small text
 * @param {boolean} [options.overview]  true: a button that shows the whole city
 * @param {boolean} [options.calm]  true: zoomed out, a junction is one small symbol unless it is held for an ambulance
 * @param {boolean} [options.drawn]  true: draw only our own roads, without tiles from a map service
 */
export function createCityMap(container, { centre = DEFAULT_CENTRE, minZoom = 13, onClick, onAmbulance, overview = false, onFollowEnd = () => {}, onTilesMissing = () => {}, zoom = 15, wheelZoom = true, calm = false, drawn = false }) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const map = L.map(container, { center: centre, zoom, minZoom, maxZoom: 19, scrollWheelZoom: wheelZoom });
  if (drawn) map.attributionControl.addAttribution(tilesFrom().attribution); // the roads come from OpenStreetMap too
  else {
    const { url, attribution } = tilesFrom(import.meta.env);
    const tiles = L.tileLayer(url, { maxZoom: 19, attribution }).addTo(map);
    let missing = 0;
    const setMissing = (count) => {
      if ((count >= MISSING_TILES) !== (missing >= MISSING_TILES)) {
        onTilesMissing(count >= MISSING_TILES);
        container.classList.toggle('map-without-tiles', count >= MISSING_TILES);
        updateRoads();
      }
      missing = count;
    };
    tiles.on('tileerror', () => setMissing(missing + 1));
    tiles.on('tileload', () => setMissing(0));
  }

  // Roads and traffic go below routes, which Leaflet draws at level 400.
  const roadPane = map.createPane('roads');
  roadPane.style.zIndex = 350;
  roadPane.style.pointerEvents = 'none';
  const canvas = L.canvas({ pane: 'roads' }); // one canvas is much lighter than thousands of SVG elements
  const heatPane = map.createPane('heat'); // its own canvas, because the whole pane is blurred
  heatPane.style.zIndex = 355;
  heatPane.style.pointerEvents = 'none';
  const heatCanvas = L.canvas({ pane: 'heat' });
  const namePane = map.createPane('names');
  namePane.style.zIndex = 360;
  namePane.style.pointerEvents = 'none';
  map.createPane('arrows').style.zIndex = 410; // above the routes, below every marker
  map.getPane('arrows').style.pointerEvents = 'none';
  const streetLayer = L.layerGroup().addTo(map);
  const borderLayer = L.layerGroup().addTo(map);
  const firstNames = L.layerGroup();
  const otherNames = L.layerGroup();
  const roadLayer = L.layerGroup();
  const signalLayer = L.layerGroup().addTo(map);
  const hospitalLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const trafficLayer = L.layerGroup().addTo(map);
  const coverageLayer = L.layerGroup().addTo(map);
  const expectedLayer = L.layerGroup().addTo(map);
  const congestionLayer = L.layerGroup().addTo(map);
  const groupLayer = L.layerGroup().addTo(map);
  const compareLayer = L.layerGroup().addTo(map);
  const junctions = new Map(); // id -> { ring, lights: [{ element, phase }], last }
  const ambulances = new Map(); // id -> { marker, samples }
  const routes = new Map(); // ambulance id -> Leaflet layer
  const nextWays = new Map(); // ambulance id -> the road after the patient
  const emergencies = new Map(); // id -> marker
  const phones = new Map(); // id -> marker of a real phone
  const hospitals = new Map(); // id -> { marker, hospital }
  let pin = null;
  let followed = null; // id of the ambulance that stays in the middle
  let zooming = false;
  let roadShapes = [];
  const hidden = new Set(); // kinds of things that the visitor switched off
  const layers = { hospitals: hospitalLayer, signals: signalLayer, routes: routeLayer, jams: congestionLayer };

  const tools = createMapTools(map);
  let roadsWanted = false;
  /** Our own roads: when somebody asks for them, or when the background does not load. */
  function updateRoads() {
    if (roadsWanted || container.classList.contains('map-without-tiles')) roadLayer.addTo(map);
    else roadLayer.remove();
  }

  map.on('click', ({ latlng }) => {
    const position = [latlng.lat, latlng.lng];
    if (!tools.takesClick(position)) onClick(position);
  });
  map.on('zoomstart', () => { zooming = true; });
  map.on('zoomend', () => { zooming = false; });
  map.on('dragstart', () => {
    if (followed === null) return;
    follow(null);
    onFollowEnd();
  });

  // Moves by the visitor, not by this program: Leaflet reports both the same way.
  let lastMovedByVisitor = -Infinity;
  const visitorMoved = () => { lastMovedByVisitor = performance.now(); };
  map.on('drag', visitorMoved);
  container.addEventListener('wheel', visitorMoved, { passive: true });
  container.addEventListener('dblclick', visitorMoved);
  container.addEventListener('touchmove', ({ touches }) => { if (touches.length > 1) visitorMoved(); }, { passive: true });
  container.addEventListener('keydown', ({ key }) => { if (/^(Arrow|[-+=_]$)/.test(key)) visitorMoved(); });
  map.zoomControl.getContainer().addEventListener('click', visitorMoved);

  if (overview) {
    const control = L.control({ position: 'topleft' });
    control.onAdd = () => {
      const bar = L.DomUtil.create('div', 'leaflet-bar');
      const button = L.DomUtil.create('button', 'overview-button', bar);
      button.type = 'button';
      button.title = 'Show the whole city';
      button.setAttribute('aria-label', button.title);
      button.textContent = '⤢';
      L.DomEvent.disableClickPropagation(bar);
      button.addEventListener('click', () => {
        visitorMoved();
        if (followed !== null) { follow(null); onFollowEnd(); }
        showCity();
      });
      return bar;
    };
    control.addTo(map);
  }

  const showDistance = () => {
    container.classList.toggle('map-far', map.getZoom() <= FAR_ZOOM);
    container.classList.toggle('map-calm', calm && map.getZoom() < LIGHTS_ZOOM);
    container.classList.toggle('map-farthest', map.getZoom() < FAR_ZOOM);
  };
  map.on('zoomend', () => { showDistance(); arrange(); });
  showDistance();

  /** Shows or hides ambulances and patients, and puts those that cover each other behind one number. */
  let lastGroups = '';
  function arrange() {
    const wanted = new Map(); // marker -> may be shown
    const parked = [];
    const add = (list, id, marker, position, off = false) => {
      const { x, y } = map.latLngToLayerPoint(position);
      list.push({ id, x, y, marker, position, off });
    };
    for (const [id, { marker, samples, busy, state }] of ambulances) {
      const visible = id === followed || !hidden.has(busy ? 'busy' : 'free');
      wanted.set(marker, visible);
      // Only waiting ambulances are grouped. One with a patient always stays in sight.
      if (visible && !busy && id !== followed) add(parked, id, marker, samples.at(-1).position, state?.startsWith('off'));
    }
    const patients = [];
    for (const [id, marker] of emergencies) {
      const visible = !hidden.has('patients');
      wanted.set(marker, visible);
      if (visible) add(patients, id, marker, marker.getLatLng());
    }
    const groups = [];
    for (const [kind, list] of [['ambulances', parked], ['patients', patients]]) {
      const byId = new Map(list.map((item) => [item.id, item]));
      for (const ids of groupNear(list, GROUP_PIXELS)) {
        const members = ids.map((id) => byId.get(id));
        members.forEach(({ marker }) => wanted.set(marker, false));
        groups.push({ kind, members });
      }
    }
    for (const [marker, visible] of wanted) {
      if (visible === map.hasLayer(marker)) continue;
      if (visible) marker.addTo(map);
      else marker.remove();
    }
    const key = JSON.stringify([map.getZoom(), groups.map(({ members }) => members.map(({ id, position, off }) => [id, position, off]))]);
    if (key === lastGroups) return;
    lastGroups = key;
    groupLayer.clearLayers();
    for (const { kind, members } of groups) {
      const bounds = L.latLngBounds(members.map(({ position }) => position));
      const title = `${members.length} ${kind} close together`;
      const names = members.map(({ marker }) => marker.options.title ?? marker.options.alt);
      const marker = L.marker(bounds.getCenter(), {
        icon: labelIcon(`group-marker group-${kind}${members.every(({ off }) => off) ? ' group-off' : ''}`, String(members.length), [34, 34]), title, alt: title, zIndexOffset: 900,
      }).addTo(groupLayer);
      marker.on('click', () => {
        if (map.getZoom() < map.getMaxZoom() && !bounds.getSouthWest().equals(bounds.getNorthEast(), 1e-5)) {
          visitorMoved();
          map.fitBounds(bounds, { padding: [80, 80], maxZoom: map.getMaxZoom(), animate: !reducedMotion.matches });
        } else L.popup().setLatLng(bounds.getCenter()).setContent(popupText(title, names)).openOn(map); // zooming in would not separate them
      });
    }
  }

  let estimates = false; // real ambulances: no times in seconds
  /** Green: free. Outlined: busy, with the minutes until it arrives. Filled blue: with the patient on board. Grey: cannot get a call. */
  function showAvailability(ambulance, { status, free, etaSeconds, emergencyId, location, nextSignal }) {
    ambulance.busy = status !== undefined && status !== 'AVAILABLE';
    const state = ambulance.busy ? `busy${status === 'TO_HOSPITAL' ? ' loaded' : ''}${nextSignal && nextSignal[1] <= NEAR_SIGNAL_SECONDS ? ' near-signal' : ''}` : free === false ? 'off' : '';
    const unsure = location === 'LOST' ? ' unsure' : '';
    const eta = emergencyId && etaSeconds != null && location !== 'LOST' ? (estimates ? `~${minutesOf(etaSeconds)} min` : formatDuration(etaSeconds)) : '';
    if (ambulance.state !== state + unsure) {
      ambulance.state = state + unsure;
      ambulance.element.className = `ambulance-marker ${state}${unsure}`;
    }
    if (ambulance.eta !== eta) {
      ambulance.eta = eta;
      ambulance.etaElement.textContent = eta;
    }
  }

  function showCity(bottomSpace = 0) {
    const points = [...ambulances.values(), ...hospitals.values()].map(({ marker }) => marker.getLatLng());
    if (points.length > 0) fit(points, bottomSpace, { paddingTopLeft: [30, 30], paddingBottomRight: [30, 30 + bottomSpace] });
  }

  function drawStreets(roads, streets) {
    streetLayer.clearLayers();
    firstNames.clearLayers();
    otherNames.clearLayers();
    const lines = STREET_STYLES.map(({ main, color, weights }) => {
      const line = L.polyline(roads.filter((_, i) => streets[i].main === main), { renderer: canvas, pane: 'roads', color, interactive: false });
      return { line: line.addTo(streetLayer), weights };
    });
    streetLabels(roads, streets).forEach(({ name, position, angle }, i) => {
      const icon = labelIcon('street-name', name, [0, 0]);
      icon.options.html.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
      L.marker(position, { icon, pane: 'names', interactive: false, keyboard: false, alt: '' }).addTo(i < FIRST_NAMES ? firstNames : otherNames);
    });
    const update = () => {
      const zoom = map.getZoom();
      for (const { line, weights } of lines) line.setStyle({ weight: weights[Math.round(zoom) - map.getMinZoom()] });
      for (const [names, from] of [[firstNames, FIRST_NAMES_ZOOM], [otherNames, ALL_NAMES_ZOOM]]) {
        if (zoom >= from) names.addTo(map);
        else names.remove();
      }
    };
    map.on('zoomend', update);
    update();
  }

  function fit(points, bottomSpace, options) {
    map.invalidateSize({ pan: false }); // the page around the map may just have changed
    map.fitBounds(points, {
      paddingTopLeft: [60, 60], paddingBottomRight: [60, 60 + bottomSpace], maxZoom: 16, animate: !reducedMotion.matches, ...options,
    });
  }

  function follow(id, zoom = 16) {
    ambulances.get(followed)?.marker.getElement()?.classList.remove('followed');
    const ambulance = ambulances.get(id);
    followed = ambulance ? id : null;
    arrange(); // a followed ambulance is never hidden or grouped
    if (!ambulance) return;
    ambulance.marker.getElement()?.classList.add('followed');
    map.setView(ambulance.marker.getLatLng(), Math.max(map.getZoom(), zoom), { animate: false });
  }

  // Signals can arrive before the network has loaded, so keep the latest.
  let latestSignals = [];
  function showSignals(signals) {
    latestSignals = signals;
    for (const [id, phase, state, corridorFor] of signals) {
      const junction = junctions.get(id);
      const key = `${phase}${state}${corridorFor}`;
      if (!junction || junction.last === key) continue; // touch the page only on a change
      junction.last = key;
      for (const light of junction.lights) {
        const changing = state === 'YELLOW' ? 'yellow' : 'green';
        const colour = light.phase === phase && state !== 'ALL_RED' ? changing : 'red';
        light.element.className = `signal-light signal-${colour}${corridorFor === null ? '' : ' held'}`;
      }
      junction.symbol.classList.toggle('held', corridorFor !== null);
      junction.ring.getElement()?.classList.toggle('active', corridorFor !== null);
    }
  }

  function setRoute(ambulanceId, route) {
    routes.get(ambulanceId)?.remove();
    routes.delete(ambulanceId);
    if (!route || route.length < 2) return;
    const lines = ['route-glow', 'route-line'].map((className) => L.polyline(route, { className, interactive: false }));
    const arrows = arrowsAlong(route).map(({ position, angle }) => {
      const icon = labelIcon('route-arrow', '', [12, 12]);
      icon.options.html.style.transform = `rotate(${angle}deg)`;
      return L.marker(position, { icon, pane: 'arrows', interactive: false, keyboard: false, alt: '' });
    });
    routes.set(ambulanceId, L.layerGroup([...lines, ...arrows]).addTo(routeLayer));
  }

  /** The road from the patient to the hospital, dashed, because nobody drives it yet. */
  function setTrip({ ambulanceId, toHospital = null }) {
    nextWays.get(ambulanceId)?.remove();
    nextWays.delete(ambulanceId);
    if (toHospital?.path.length > 1) nextWays.set(ambulanceId, L.polyline(toHospital.path, { className: 'route-next', interactive: false }).addTo(routeLayer));
  }

  function setEmergency({ id, pin, position: crossing, severity, status }) {
    const position = pin ?? crossing; // the exact place, if it is known
    // Once the patient is on board, the marker has done its job.
    const visible = ['WAITING', 'TO_PATIENT', 'ON_SCENE'].includes(status);
    const icon = withTag(labelIcon(`emergency-marker severity-${severity}`, SEVERITY_MARKS[severity], [26, 26]), SEVERITY_NAMES[severity]);
    if (visible && emergencies.has(id)) {
      emergencies.get(id).setLatLng(position); // a dispatcher may have corrected it
      emergencies.get(id).setIcon(icon); // the driver may have changed the severity
    } else if (visible) {
      const marker = L.marker(position, { icon, alt: 'Emergency', interactive: false, keyboard: false, zIndexOffset: 500 });
      emergencies.set(id, marker);
    } else if (!visible && emergencies.has(id)) {
      emergencies.get(id).remove();
      emergencies.delete(id);
    }
    arrange();
  }

  const hospitalPopup = ({ name, specialties, ...beds }) => popupText(name, [
    `Specialties: ${specialties.join(', ')}`,
    `Beds: ${describeBeds(beds)}`,
    beds.bedsAt === undefined ? 'Beds and specialties are simulated' : 'Call the hospital before you rely on this',
  ]);

  let frame = requestAnimationFrame(function draw() {
    const time = performance.now() - RENDER_DELAY_MS;
    for (const [id, { marker, samples }] of ambulances) {
      const position = reducedMotion.matches ? samples.at(-1)?.position : positionAt(samples, time);
      if (!position) continue;
      marker.setLatLng(position);
      if (id === followed && !zooming) map.panTo(position, { animate: false });
    }
    frame = requestAnimationFrame(draw);
  });

  return {
    /** box: the service area. The map also has roads around it, so without one the border is around all roads. */
    setNetwork({ roads, junctions: list, streets, box }) {
      roadLayer.clearLayers();
      signalLayer.clearLayers();
      junctions.clear();
      roadShapes = roads;
      borderLayer.clearLayers();
      if (overview) L.rectangle(box ? [[box.south, box.west], [box.north, box.east]] : L.latLngBounds(roads.flat()), { className: 'area-border', fill: false, interactive: false }).addTo(borderLayer);
      if (drawn) drawStreets(roads, streets);
      L.polyline(roads, { renderer: canvas, pane: 'roads', color: '#6d87a8', weight: 1.5, interactive: false }).addTo(roadLayer);
      for (const { id, name, position, approaches } of list) {
        const ring = L.circleMarker(position, { radius: 20, className: 'corridor-ring', interactive: false }).addTo(signalLayer);
        const symbol = labelIcon('signal-symbol', '', [9, 19]);
        L.marker(position, { icon: symbol, title: `Signal at ${name}`, alt: `Signal at ${name}`, keyboard: false })
          .bindPopup(popupText(name, ['Location from OpenStreetMap', 'Timings are simulated', 'Zoom in to see its lights']))
          .addTo(signalLayer);
        const lights = approaches.map((approach) => {
          const icon = labelIcon('signal-light', '', [12, 12]);
          L.marker(approach.position, { icon, alt: `Signal at ${name}`, keyboard: false })
            .bindPopup(popupText(name, ['Location from OpenStreetMap', 'Timings are simulated']))
            .addTo(signalLayer);
          return { element: icon.options.html, phase: approach.phase };
        });
        junctions.set(id, { ring, lights, symbol: symbol.options.html, last: '' });
      }
      showSignals(latestSignals);
    },

    setHospitals(list) {
      hospitalLayer.clearLayers();
      hospitals.clear();
      for (const hospital of list) {
        const { id, name, position } = hospital;
        const icon = withTag(labelIcon('hospital-marker', 'H', [26, 26]), name);
        const marker = L.marker(position, { icon, title: name, alt: `Hospital: ${name}` })
          .bindPopup(() => hospitalPopup(hospitals.get(id).hospital)) // made when it opens, so the age is right
          .addTo(hospitalLayer);
        hospitals.set(id, { marker, hospital });
      }
    },

    setBeds({ id, freeBeds, freeIcuBeds, bedsAt, bedsHidden }) {
      const entry = hospitals.get(id);
      if (!entry) return;
      entry.hospital = { ...entry.hospital, freeBeds, freeIcuBeds, bedsAt, bedsHidden };
      entry.marker.setPopupContent(() => hospitalPopup(entry.hospital));
    },

    /** Full state: replaces all ambulances and routes. */
    applySnapshot({ ambulances: list, emergencies: open, hospitals: beds, signals, trips = [] }) {
      showSignals(signals);
      routeLayer.clearLayers();
      routes.clear();
      nextWays.clear();
      trips.forEach(setTrip);
      for (const marker of emergencies.values()) marker.remove();
      emergencies.clear();
      open.forEach(setEmergency);
      beds.forEach((each) => this.setBeds(each));
      for (const { marker } of ambulances.values()) marker.remove();
      ambulances.clear();
      for (const state of list) {
        const { id, code, position, route, location } = state;
        const icon = labelIcon('ambulance-marker', code.replace('AMB-', 'A'), [34, 24]);
        const element = icon.options.html;
        const etaElement = document.createElement('span');
        etaElement.className = 'marker-eta';
        etaElement.setAttribute('aria-hidden', 'true'); // the lists next to the map say it too
        element.append(etaElement);
        const marker = L.marker(position, { icon, title: code, alt: `Ambulance ${code}`, zIndexOffset: 1000 });
        if (onAmbulance) marker.on('click', () => onAmbulance(id));
        else marker.bindPopup(ambulancePopup(code, location));
        const ambulance = { marker, element, etaElement, code, location, samples: [{ time: performance.now(), position }] };
        ambulances.set(id, ambulance);
        showAvailability(ambulance, state);
        setRoute(id, route);
      }
      arrange();
      if (followed !== null) follow(followed);
    },

    setRoute,
    setTrip,
    setEmergency,
    setEstimates(on) { estimates = on; },

    /** Real phones that share their location. */
    setPhones(list) {
      for (const [id, marker] of phones) {
        if (list.some((phone) => phone.id === id)) continue;
        marker.remove();
        phones.delete(id);
      }
      for (const { id, name, position } of list) {
        if (phones.has(id)) {
          phones.get(id).setLatLng(position);
          continue;
        }
        const icon = labelIcon('ambulance-marker phone-marker', name.replace('Phone ', 'P'), [34, 24]);
        phones.set(id, L.marker(position, { icon, title: name, alt: name, zIndexOffset: 1100 })
          .bindPopup(popupText(name, ['A real phone that shares its movement', 'It is not sent to patients']))
          .addTo(map));
      }
    },

    /** Slower roads are drawn thicker and brighter. Pass null to hide them. */
    setTraffic(levels) {
      trafficLayer.clearLayers();
      if (!levels) return;
      TRAFFIC_STYLES.forEach(({ from, weight, opacity }, i) => {
        const to = TRAFFIC_STYLES[i + 1]?.from ?? Infinity;
        const roads = roadShapes.filter((_, road) => levels[road] >= from && levels[road] < to);
        L.polyline(roads, { renderer: canvas, pane: 'roads', color: '#b4530a', weight, opacity, interactive: false }).addTo(trafficLayer);
      });
    },

    /** Colours roads by the drive from the closest waiting spot. Pass null to hide it. */
    setCoverage(view) {
      coverageLayer.clearLayers();
      if (!view) return;
      COVERAGE_STYLES.forEach((style, band) => {
        const roads = roadShapes.filter((_, road) => view.bands[road] === band);
        L.polyline(roads, { renderer: canvas, pane: 'roads', opacity: 0.95, interactive: false, ...style }).addTo(coverageLayer);
      });
      for (const position of view.spots) {
        L.marker(position, {
          icon: labelIcon('pin-marker', 'P', [28, 28]), alt: 'Planned waiting spot', interactive: false, keyboard: false,
        }).addTo(coverageLayer);
      }
    },

    setCongestion(areas) {
      congestionLayer.clearLayers();
      for (const { position, radiusMeters, multiplier } of areas) {
        L.circle(position, { radius: radiusMeters, className: 'congestion-area', interactive: false }).addTo(congestionLayer);
        // On the upper edge, because the middle is often a junction with lights.
        L.marker([position[0] + radiusMeters / METERS_PER_DEGREE, position[1]], {
          icon: labelIcon('congestion-label', `${multiplier}x slower`, [80, 20]), alt: 'Congestion', interactive: false, keyboard: false,
        }).addTo(congestionLayer);
      }
    },

    /** Shows where the user clicked, or nothing when position is null. */
    setPin(position) {
      pin?.remove();
      pin = position && L.marker(position, {
        icon: labelIcon('pin-marker', '+', [28, 28]), alt: 'Chosen place', interactive: false, keyboard: false,
      }).addTo(map);
    },

    /** The routes a dispatcher compares. The current one is drawn already, so it only gets its number. */
    setRouteOptions(options) {
      compareLayer.clearLayers();
      options.forEach(({ path, current }, i) => {
        if (!current) L.polyline(path, { className: 'compare-line', interactive: false }).addTo(compareLayer);
        const middle = path[Math.floor(path.length / 2)];
        L.marker(middle, { icon: labelIcon('pin-marker', String(i + 1), [28, 28]), alt: `Route ${i + 1}`, interactive: false, keyboard: false }).addTo(compareLayer);
      });
    },

    /** Draws the compare tool's points and, when known, its route. */
    setComparison(points, path = null) {
      compareLayer.clearLayers();
      if (path) L.polyline(path, { className: 'compare-line', interactive: false }).addTo(compareLayer);
      points.forEach((position, i) => {
        const icon = labelIcon('pin-marker', i === 0 ? 'A' : 'B', [28, 28]);
        L.marker(position, { icon, alt: i === 0 ? 'Start' : 'End', interactive: false, keyboard: false }).addTo(compareLayer);
      });
    },

    getCenter() {
      const { lat, lng } = map.getCenter();
      return [lat, lng];
    },

    /** Frequent update: positions and signals. */
    applyState({ ambulances: list, signals }) {
      showSignals(signals);
      const time = performance.now();
      for (const state of list) {
        const { id, position, location } = state;
        const ambulance = ambulances.get(id);
        if (!ambulance) continue;
        showAvailability(ambulance, state);
        ambulance.samples = addSample(ambulance.samples, { time, position });
        if (ambulance.location === location) continue;
        ambulance.location = location;
        if (!onAmbulance) ambulance.marker.setPopupContent(ambulancePopup(ambulance.code, location));
      }
      arrange();
    },

    /** Switches one kind of thing on or off: free, busy, patients, hospitals, signals, routes or jams. */
    setVisible(kind, visible) {
      if (visible) hidden.delete(kind);
      else hidden.add(kind);
      if (!layers[kind]) arrange();
      else if (visible) layers[kind].addTo(map);
      else layers[kind].remove();
      if (kind !== 'signals' || !visible) return;
      for (const junction of junctions.values()) junction.last = ''; // Leaflet drew the rings again, without their state
      showSignals(latestSignals);
    },

    /** Where calls are expected, stronger colour for more. Pass null to hide it. */
    setExpectedCalls(expected) {
      expectedLayer.clearLayers();
      if (!expected) return;
      expected.areas.forEach(({ position, callsPerHour }, i) => {
        L.circle(position, {
          renderer: heatCanvas, pane: 'heat', radius: expected.radiusMeters * 1.2, stroke: false, interactive: false,
          fillColor: '#c42c8c', fillOpacity: 0.04 + 0.66 * Math.min(1, callsPerHour / MANY_CALLS),
        }).addTo(expectedLayer);
        if (i >= 3) return;
        L.marker(position, {
          icon: labelIcon('expected-label', `${i + 1}`, [24, 24]), alt: `Area ${i + 1} by expected calls`, interactive: false, keyboard: false,
        }).addTo(expectedLayer);
      });
    },

    showRoads(visible) {
      roadsWanted = visible;
      updateRoads();
    },

    ...tools.methods,

    /** calm: faded, so that our symbols stand out. plain: all details. contrast: strong and without colours. */
    setStyle(style) { container.dataset.style = style; },

    /** Keeps an ambulance in the middle of the map. Pass null to stop. */
    follow,

    /** Moves the map so that all points are visible. Keeps some space for a box at the bottom. */
    showPoints: (points, bottomSpace = 0) => fit(points, bottomSpace),

    /** Shows every ambulance and hospital. */
    showCity,

    /** Every open call, and the ambulances that are busy with them. */
    showEmergencies() {
      const busy = [...ambulances.values()].filter((ambulance) => ambulance.busy);
      const points = [...emergencies.values(), ...busy.map(({ marker }) => marker)].map((marker) => marker.getLatLng());
      if (points.length > 0) fit(points, 0);
    },

    /** Shows a patient and the ambulance that was sent, unless the visitor is looking at something else. */
    showTrip({ position, ambulanceId }) {
      const ambulance = ambulances.get(ambulanceId);
      if (!ambulance || followed !== null || !mayMoveMap(performance.now(), lastMovedByVisitor)) return;
      fit([position, ambulance.marker.getLatLng()], 0);
    },

    showPlace(position) {
      map.setView(position, Math.max(map.getZoom(), 16), { animate: !reducedMotion.matches });
    },

    destroy() {
      cancelAnimationFrame(frame);
      map.remove();
    },
  };
}
