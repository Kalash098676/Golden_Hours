// Things on the map that belong only to the person who looks at it: their own place, a found place and a ruler.

import L from 'leaflet';
import { formatMeters, metersBetween } from './places.js';

function mark(className, text = '') {
  const element = document.createElement('div');
  element.className = className;
  element.textContent = text;
  return element;
}
const icon = (element, size) => L.divIcon({ html: element, className: '', iconSize: [size, size] });

export function createMapTools(map) {
  const ownLayer = L.layerGroup().addTo(map);
  const foundLayer = L.layerGroup().addTo(map);
  const rulerLayer = L.layerGroup().addTo(map);
  let points = null; // null: the ruler is off
  let onLength = null;

  function drawRuler() {
    rulerLayer.clearLayers();
    L.polyline(points, { className: 'ruler-line', interactive: false }).addTo(rulerLayer);
    for (const point of points) L.marker(point, { icon: icon(mark('ruler-point'), 12), alt: 'Measured point', interactive: false, keyboard: false }).addTo(rulerLayer);
    onLength(points.slice(1).reduce((sum, point, i) => sum + metersBetween(points[i], point), 0), points.length);
  }

  return {
    /** @returns {boolean} true: the click was for the ruler */
    takesClick(position) {
      if (!points) return false;
      points.push(position);
      drawRuler();
      return true;
    },
    methods: {
      /** The place that the browser gave us. The circle shows how exact it is. Null removes it. */
      setOwnPlace(place) {
        ownLayer.clearLayers();
        if (!place) return;
        L.circle(place.position, { radius: place.accuracy, className: 'own-accuracy', interactive: false }).addTo(ownLayer);
        L.marker(place.position, { icon: icon(mark('own-place'), 20), title: 'You are here', alt: 'You are here', zIndexOffset: 1200 })
          .bindPopup(`You are here, exact to about ${formatMeters(place.accuracy)}`).addTo(ownLayer);
      },
      setFoundPlace(place) {
        foundLayer.clearLayers();
        if (place) L.marker(place.position, { icon: icon(mark('found-place'), 28), title: place.name, alt: `Found: ${place.name}`, zIndexOffset: 1150 }).addTo(foundLayer);
      },
      /** @param {((meters: number, points: number) => void) | null} callback  null ends measuring */
      measure(callback) {
        onLength = callback;
        points = callback && [];
        rulerLayer.clearLayers();
      },
    },
  };
}
