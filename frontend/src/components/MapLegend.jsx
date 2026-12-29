/** Explains the map's symbols. Closed at first, so it does not hide the map. */
export default function MapLegend() {
  return (
    <details className="map-legend">
      <summary>Map key</summary>
      <ul>
        <li><span className="ambulance-marker">A1</span>Ambulance and its route</li>
        <li><span className="emergency-marker still severity-1">C</span>Critical patient</li>
        <li><span className="emergency-marker still severity-2">S</span>Serious patient</li>
        <li><span className="emergency-marker still severity-3">N</span>Normal patient</li>
        <li><span className="hospital-marker">H</span>Hospital, click for beds</li>
        <li><span className="signal-pair"><i className="signal-light signal-red" /><i className="signal-light signal-yellow" /><i className="signal-light signal-green" /></span>Signal</li>
        <li><svg width="26" height="26" aria-hidden="true"><circle className="corridor-ring active" cx="13" cy="13" r="10" /></svg>Held for an ambulance</li>
      </ul>
    </details>
  );
}
