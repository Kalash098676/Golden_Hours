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

export function createCityMap(container) {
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
  const ambulances = new Map(); // id -> { marker, samples }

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

    setHospitals(hospitals) {
      hospitalLayer.clearLayers();
      for (const { name, position, specialties, freeBeds, totalBeds } of hospitals) {
        L.marker(position, { icon: labelIcon('hospital-marker', 'H', [26, 26]), title: name, alt: `Hospital: ${name}` })
          .bindPopup(popupText(name, [
            `Specialties: ${specialties.join(', ')}`,
            `Beds: ${freeBeds} of ${totalBeds} free`,
            'Beds and specialties are simulated',
          ]))
          .addTo(hospitalLayer);
      }
    },

    /** Full state: replaces all ambulances and routes. */
    applySnapshot(list) {
      routeLayer.clearLayers();
      for (const { marker } of ambulances.values()) marker.remove();
      ambulances.clear();
      for (const { id, code, position, route } of list) {
        const icon = labelIcon('ambulance-marker', code.replace('AMB-', 'A'), [34, 24]);
        const marker = L.marker(position, { icon, title: code, alt: `Ambulance ${code}`, zIndexOffset: 1000 })
          .bindPopup(popupText(code, ['Simulated ambulance']))
          .addTo(map);
        ambulances.set(id, { marker, samples: [{ time: performance.now(), position }] });
        if (route) {
          for (const className of ['route-glow', 'route-line']) {
            L.polyline(route, { className, interactive: false }).addTo(routeLayer);
          }
        }
      }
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
