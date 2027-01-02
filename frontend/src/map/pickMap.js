// A small map on which a place is chosen: for a new hospital, and for a patient who books an ambulance.

import L from 'leaflet';
import { tilesFrom } from './tiles.js';

const INDIA = { centre: [22.5, 79], zoom: 4 };

function pinIcon(className, text) {
  const element = document.createElement('div');
  element.className = `pick-pin ${className}`;
  element.textContent = text;
  return L.divIcon({ html: element, className: '', iconSize: [30, 30] });
}

/** @param {(position: number[]) => void} onPick  after a click or a tap */
export function createPickMap(container, { onPick, centre = INDIA.centre, zoom = INDIA.zoom }) {
  const map = L.map(container, { center: centre, zoom, maxZoom: 19, minZoom: 3, worldCopyJump: true });
  const { url, attribution } = tilesFrom(import.meta.env);
  L.tileLayer(url, { maxZoom: 19, attribution }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  map.on('click', ({ latlng: { lat, lng } }) => onPick([lat, lng].map((degrees) => Math.round(degrees * 1e6) / 1e6)));
  return {
    /**
     * @param {{ centre: number[], radiusKm: number } | null} options.circle  the service area
     * @param {{ kind: 'hospital' | 'ambulance' | 'patient', text: string, title: string, position: number[] }[]} options.pins
     * @param {number[][] | null} [options.path]  a route
     */
    draw({ circle = null, pins, path = null }) {
      layer.clearLayers();
      if (path?.length > 1) for (const className of ['route-glow', 'route-line']) L.polyline(path, { className, interactive: false }).addTo(layer);
      if (circle) L.circle(circle.centre, { radius: circle.radiusKm * 1000, className: 'service-circle', interactive: false }).addTo(layer);
      for (const { kind, text, title, position } of pins) L.marker(position, { icon: pinIcon(kind, text), title, alt: title, interactive: false, keyboard: false }).addTo(layer);
    },
    /** The whole service area. */
    fit({ centre: middle, radiusKm }) { map.fitBounds(L.latLng(middle).toBounds(radiusKm * 2000)); },
    showAll: (positions) => map.fitBounds(L.latLngBounds(positions), { padding: [40, 40], maxZoom: 16 }),
    show: (position, closeUp = 16) => map.setView(position, closeUp),
    getCenter: () => { const { lat, lng } = map.getCenter(); return [lat, lng]; },
    destroy: () => map.remove(),
  };
}
