// Everything Leaflet. React creates this once and then calls its methods, so
// 60 position changes per second never cause a React re-render.

import L from 'leaflet';
import { addSample, positionAt, RENDER_DELAY_MS } from './interpolation.js';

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

const SEVERITY_MARKS = { 1: 'C', 2: 'S', 3: 'M' }; // letters, so colour is not the only sign

export function createCityMap(container, { onClick }) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const map = L.map(container, { center: CENTER, zoom: 15, minZoom: 13, maxZoom: 19 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  const roadLayer = L.layerGroup();
  const signalLayer = L.layerGroup().addTo(map);
  const hospitalLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const compareLayer = L.layerGroup().addTo(map);
  const ambulances = new Map(); // id -> { marker, samples }
  const routes = new Map(); // ambulance id -> Leaflet layer
  const emergencies = new Map(); // id -> marker
  const hospitals = new Map(); // id -> { marker, hospital }
  let pin = null;

  map.on('click', ({ latlng }) => onClick([latlng.lat, latlng.lng]));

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
    if (visible && !emergencies.has(id)) {
      const icon = labelIcon(`emergency-marker severity-${severity}`, SEVERITY_MARKS[severity], [26, 26]);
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
    for (const { marker, samples } of ambulances.values()) {
      const position = reducedMotion.matches ? samples.at(-1)?.position : positionAt(samples, time);
      if (position) marker.setLatLng(position);
    }
    frame = requestAnimationFrame(draw);
  });

  return {
    setNetwork({ roads, signals }) {
      roadLayer.clearLayers();
      signalLayer.clearLayers();
      // One canvas is much lighter than thousands of SVG elements.
      L.polyline(roads, { renderer: L.canvas(), color: '#5b8296', weight: 1.5, interactive: false }).addTo(roadLayer);
      for (const { position } of signals) {
        L.marker(position, { icon: labelIcon('signal-marker', '', [10, 10]), alt: 'Traffic signal', keyboard: false })
          .bindPopup(popupText('Traffic signal', ['Location from OpenStreetMap', 'Signal cycles arrive in Phase 3']))
          .addTo(signalLayer);
      }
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
    applySnapshot({ ambulances: list, emergencies: open, hospitals: beds }) {
      routeLayer.clearLayers();
      routes.clear();
      for (const marker of emergencies.values()) marker.remove();
      emergencies.clear();
      open.forEach(setEmergency);
      for (const { id, freeBeds } of beds) this.setFreeBeds(id, freeBeds);
      for (const { marker } of ambulances.values()) marker.remove();
      ambulances.clear();
      for (const { id, code, position, route } of list) {
        const icon = labelIcon('ambulance-marker', code.replace('AMB-', 'A'), [34, 24]);
        const marker = L.marker(position, { icon, title: code, alt: `Ambulance ${code}`, zIndexOffset: 1000 })
          .bindPopup(popupText(code, ['Simulated ambulance']))
          .addTo(map);
        ambulances.set(id, { marker, samples: [{ time: performance.now(), position }] });
        setRoute(id, route);
      }
    },

    setRoute,
    setEmergency,

    /** Shows where the user clicked, or nothing when position is null. */
    setPin(position) {
      pin?.remove();
      pin = position && L.marker(position, {
        icon: labelIcon('pin-marker', '+', [28, 28]), alt: 'Chosen place', interactive: false, keyboard: false,
      }).addTo(map);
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

    /** Frequent update: positions only. */
    applyState(list) {
      const time = performance.now();
      for (const { id, position } of list) {
        const ambulance = ambulances.get(id);
        if (ambulance) ambulance.samples = addSample(ambulance.samples, { time, position });
      }
    },

    showRoads(visible) {
      if (visible) roadLayer.addTo(map);
      else roadLayer.remove();
    },

    focusAmbulance(id) {
      const ambulance = ambulances.get(id);
      if (ambulance) map.setView(ambulance.marker.getLatLng(), 17, { animate: !reducedMotion.matches });
    },

    destroy() {
      cancelAnimationFrame(frame);
      map.remove();
    },
  };
}
