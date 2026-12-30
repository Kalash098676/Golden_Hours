// Everything Leaflet. React creates this once and then calls its methods, so
// 60 position changes per second never cause a React re-render.

import L from 'leaflet';
import { mayMoveMap } from './autoView.js';
import { addSample, positionAt, RENDER_DELAY_MS } from './interpolation.js';
import { streetLabels } from './streets.js';

const CENTER = [12.9784, 77.6408];

/** Builds an icon from text safely: names are never treated as HTML. */
function labelIcon(className, text, size) {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  return L.divIcon({ html: element, className: '', iconSize: size });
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

// White, because red, yellow and green are only for signals and severity.
const TRAFFIC_STYLES = [
  { from: 1.25, weight: 1.5, opacity: 0.45 },
  { from: 1.6, weight: 3, opacity: 0.65 },
  { from: 2.2, weight: 5, opacity: 0.9 },
];
// One colour from dark to light, so the places with the longest drive stand out.
const COVERAGE_STYLES = [
  { color: '#5b4bb0', weight: 2 },
  { color: '#9a8bea', weight: 3 },
  { color: '#ded6ff', weight: 4 },
];
// The drawn map: line widths grow with the zoom level, from 13 to 19.
const STREET_STYLES = [
  { main: false, color: '#1f2a4c', weights: [0.8, 1.1, 1.8, 3, 5, 8, 13] },
  { main: true, color: '#3b4f86', weights: [2, 3, 4.5, 7, 10, 15, 22] },
];
const FIRST_NAMES = 6; // longest roads, named earlier than the others
const FIRST_NAMES_ZOOM = 14;
const ALL_NAMES_ZOOM = 15;
const SEVERITY_MARKS = { 1: 'C', 2: 'S', 3: 'N' }; // letters, so colour is not the only sign

const METERS_PER_DEGREE = 111_320; // of latitude

/**
 * @param {() => void} [options.onFollowEnd]  called when the user drags the map away from a followed ambulance
 * @param {boolean} [options.drawn]  true: draw only our own roads, without tiles from a map service
 */
const ambulancePopup = (code, location) => popupText(code, [
  location === 'GPS' || location === 'LOST' ? 'Moves with the phone of its driver' : 'Simulated ambulance',
]);

export function createCityMap(container, { onClick, onFollowEnd = () => {}, zoom = 15, wheelZoom = true, drawn = false }) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const map = L.map(container, { center: CENTER, zoom, minZoom: 13, maxZoom: 19, scrollWheelZoom: wheelZoom });
  const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  if (drawn) map.attributionControl.addAttribution(attribution); // the roads come from there too
  else L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution }).addTo(map);

  // Roads and traffic go below routes, which Leaflet draws at level 400.
  const roadPane = map.createPane('roads');
  roadPane.style.zIndex = 350;
  roadPane.style.pointerEvents = 'none';
  const canvas = L.canvas({ pane: 'roads' }); // one canvas is much lighter than thousands of SVG elements
  const namePane = map.createPane('names');
  namePane.style.zIndex = 360;
  namePane.style.pointerEvents = 'none';
  const streetLayer = L.layerGroup().addTo(map);
  const firstNames = L.layerGroup();
  const otherNames = L.layerGroup();
  const roadLayer = L.layerGroup();
  const signalLayer = L.layerGroup().addTo(map);
  const hospitalLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const trafficLayer = L.layerGroup().addTo(map);
  const coverageLayer = L.layerGroup().addTo(map);
  const congestionLayer = L.layerGroup().addTo(map);
  const compareLayer = L.layerGroup().addTo(map);
  const junctions = new Map(); // id -> { ring, lights: [{ element, phase }], last }
  const ambulances = new Map(); // id -> { marker, samples }
  const routes = new Map(); // ambulance id -> Leaflet layer
  const emergencies = new Map(); // id -> marker
  const phones = new Map(); // id -> marker of a real phone
  const hospitals = new Map(); // id -> { marker, hospital }
  let pin = null;
  let followed = null; // id of the ambulance that stays in the middle
  let zooming = false;
  let roadShapes = [];

  map.on('click', ({ latlng }) => onClick([latlng.lat, latlng.lng]));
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
        light.element.className = `signal-light signal-${colour}`;
      }
      junction.ring.getElement()?.classList.toggle('active', corridorFor !== null);
    }
  }

  function setRoute(ambulanceId, route) {
    routes.get(ambulanceId)?.remove();
    routes.delete(ambulanceId);
    if (!route || route.length < 2) return;
    const lines = ['route-glow', 'route-line'].map((className) => L.polyline(route, { className, interactive: false }));
    routes.set(ambulanceId, L.layerGroup(lines).addTo(routeLayer));
  }

  function setEmergency({ id, position, severity, status }) {
    // Once the patient is on board, the marker has done its job.
    const visible = ['WAITING', 'TO_PATIENT', 'ON_SCENE'].includes(status);
    const icon = labelIcon(`emergency-marker severity-${severity}`, SEVERITY_MARKS[severity], [26, 26]);
    if (visible && emergencies.has(id)) {
      emergencies.get(id).setIcon(icon); // the driver may have changed the severity
    } else if (visible) {
      const marker = L.marker(position, { icon, alt: 'Emergency', interactive: false, keyboard: false, zIndexOffset: 500 });
      emergencies.set(id, marker.addTo(map));
    } else if (!visible && emergencies.has(id)) {
      emergencies.get(id).remove();
      emergencies.delete(id);
    }
  }

  const hospitalPopup = ({ name, specialties, freeBeds, totalBeds }) => popupText(name, [
    `Specialties: ${specialties.join(', ')}`,
    `Beds: ${freeBeds} of ${totalBeds} free`,
    'Beds and specialties are simulated',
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
    setNetwork({ roads, junctions: list, streets }) {
      roadLayer.clearLayers();
      signalLayer.clearLayers();
      junctions.clear();
      roadShapes = roads;
      if (drawn) drawStreets(roads, streets);
      L.polyline(roads, { renderer: canvas, pane: 'roads', color: '#5b8296', weight: 1.5, interactive: false }).addTo(roadLayer);
      for (const { id, name, position, approaches } of list) {
        const ring = L.circleMarker(position, { radius: 20, className: 'corridor-ring', interactive: false }).addTo(signalLayer);
        const lights = approaches.map((approach) => {
          const icon = labelIcon('signal-light', '', [12, 12]);
          L.marker(approach.position, { icon, alt: `Signal at ${name}`, keyboard: false })
            .bindPopup(popupText(name, ['Location from OpenStreetMap', 'Timings are simulated']))
            .addTo(signalLayer);
          return { element: icon.options.html, phase: approach.phase };
        });
        junctions.set(id, { ring, lights, last: '' });
      }
      showSignals(latestSignals);
    },

    setHospitals(list) {
      hospitalLayer.clearLayers();
      hospitals.clear();
      for (const hospital of list) {
        const { id, name, position } = hospital;
        const icon = labelIcon('hospital-marker', 'H', [26, 26]);
        const marker = L.marker(position, { icon, title: name, alt: `Hospital: ${name}` })
          .bindPopup(hospitalPopup(hospital))
          .addTo(hospitalLayer);
        hospitals.set(id, { marker, hospital });
      }
    },

    setFreeBeds(id, freeBeds) {
      const entry = hospitals.get(id);
      if (!entry) return;
      entry.hospital = { ...entry.hospital, freeBeds };
      entry.marker.setPopupContent(hospitalPopup(entry.hospital));
    },

    /** Full state: replaces all ambulances and routes. */
    applySnapshot({ ambulances: list, emergencies: open, hospitals: beds, signals }) {
      showSignals(signals);
      routeLayer.clearLayers();
      routes.clear();
      for (const marker of emergencies.values()) marker.remove();
      emergencies.clear();
      open.forEach(setEmergency);
      for (const { id, freeBeds } of beds) this.setFreeBeds(id, freeBeds);
      for (const { marker } of ambulances.values()) marker.remove();
      ambulances.clear();
      for (const { id, code, position, route, location } of list) {
        const icon = labelIcon('ambulance-marker', code.replace('AMB-', 'A'), [34, 24]);
        const marker = L.marker(position, { icon, title: code, alt: `Ambulance ${code}`, zIndexOffset: 1000 })
          .bindPopup(ambulancePopup(code, location))
          .addTo(map);
        ambulances.set(id, { marker, code, location, samples: [{ time: performance.now(), position }] });
        setRoute(id, route);
      }
      if (followed !== null) follow(followed);
    },

    setRoute,
    setEmergency,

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
        L.polyline(roads, { renderer: canvas, pane: 'roads', color: '#ffffff', weight, opacity, interactive: false }).addTo(trafficLayer);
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

    /** Draws the compare tool's points and, when known, its route. */
    /** The routes a dispatcher compares. The current one is drawn already, so it only gets its number. */
    setRouteOptions(options) {
      compareLayer.clearLayers();
      options.forEach(({ path, current }, i) => {
        if (!current) L.polyline(path, { className: 'compare-line', interactive: false }).addTo(compareLayer);
        const middle = path[Math.floor(path.length / 2)];
        L.marker(middle, { icon: labelIcon('pin-marker', String(i + 1), [28, 28]), alt: `Route ${i + 1}`, interactive: false, keyboard: false }).addTo(compareLayer);
      });
    },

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
      for (const { id, position, location } of list) {
        const ambulance = ambulances.get(id);
        if (!ambulance) continue;
        ambulance.samples = addSample(ambulance.samples, { time, position });
        if (ambulance.location === location) continue;
        ambulance.location = location;
        ambulance.marker.setPopupContent(ambulancePopup(ambulance.code, location));
      }
    },

    showRoads(visible) {
      if (visible) roadLayer.addTo(map);
      else roadLayer.remove();
    },

    /** Keeps an ambulance in the middle of the map. Pass null to stop. */
    follow,

    /** Moves the map so that all points are visible. Keeps some space for a box at the bottom. */
    showPoints: (points, bottomSpace = 0) => fit(points, bottomSpace),

    /** Shows every ambulance and hospital. */
    showCity(bottomSpace = 0) {
      const points = [...ambulances.values(), ...hospitals.values()].map(({ marker }) => marker.getLatLng());
      if (points.length > 0) fit(points, bottomSpace, { paddingTopLeft: [30, 30], paddingBottomRight: [30, 30 + bottomSpace] });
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
