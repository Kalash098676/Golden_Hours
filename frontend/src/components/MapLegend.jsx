const LAYERS = [
  ['free', 'Free ambulance', <span className="ambulance-marker">A1</span>],
  ['busy', 'Busy ambulance. Filled: the patient is on board', (
    <span className="mark-row"><span className="ambulance-marker busy">A1</span><span className="ambulance-marker busy loaded">A1</span></span>
  )],
  ['near', 'Close to a signal', <span className="ambulance-marker busy near-signal">A1</span>],
  ['unsure', 'Its place is not reliable', <span className="ambulance-marker unsure">A1</span>],
  ['patients', 'Patient: Critical, Serious or Normal', (
    <span className="mark-row">
      <span className="emergency-marker still severity-1">C</span>
      <span className="emergency-marker still severity-2">S</span>
      <span className="emergency-marker still severity-3">N</span>
    </span>
  )],
  ['hospitals', 'Hospital, click for beds', <span className="hospital-marker">H</span>],
  ['signals', 'Signal, zoom in for its lights. Dashed ring: held for an ambulance', (
    <span className="signal-pair"><i className="signal-light signal-red" /><i className="signal-light signal-yellow" /><i className="signal-light signal-green" /></span>
  )],
  ['routes', 'Route of an ambulance', <svg width="34" height="8" aria-hidden="true"><path className="route-line" d="M0 4h34" /></svg>],
  ['jams', 'Traffic jam', <svg width="26" height="26" aria-hidden="true"><circle className="congestion-area" cx="13" cy="13" r="11" /></svg>],
];

const STYLES = { calm: 'Calm', plain: 'Detailed', contrast: 'High contrast' };

/**
 * Explains the symbols, and switches each kind on or off. Closed at first, so it does not hide the map.
 * @param {{ shown: object, show: (layer: string, visible: boolean) => void }} layers  from useMapLayers
 * @param {{ data: object|null, shown: boolean, setShown: Function }} expected  from useExpectedCalls
 */
export default function MapLegend({ layers, expected, realOnly = false, hasBackground = false }) {
  const kinds = realOnly ? LAYERS.filter(([key]) => key !== 'signals' && key !== 'near') : LAYERS;
  const hidden = kinds.filter(([key]) => layers.shown[key] === false).length;
  return (
    <details className="map-legend">
      <summary>
        <span>Map key and filters{hidden > 0 && ` (${hidden} hidden)`}</span>
        <span className="short-key" aria-hidden="true">
          <span className="ambulance-marker">A1</span>Free
          <span className="ambulance-marker busy">A1</span>Busy
          <span className="emergency-marker still severity-1">C</span>Patient
          <span className="hospital-marker">H</span>Hospital
        </span>
      </summary>
      <ul>
        {kinds.map(([key, text, symbol]) => (
          <li key={key}>
            {key === 'near' || key === 'unsure' ? <span className="key-only"><span /><span className="symbol" aria-hidden="true">{symbol}</span>{text}</span> : (
              <label>
                <input type="checkbox" checked={layers.shown[key]} onChange={(event) => layers.show(key, event.target.checked)} />
                <span className="symbol" aria-hidden="true">{symbol}</span>{text}
              </label>
            )}
          </li>
        ))}
        {expected && <li>
          <label>
            <input type="checkbox" checked={expected.shown} onChange={(event) => expected.setShown(event.target.checked)} />
            <span className="symbol" aria-hidden="true"><span className="expected-mark" /></span>Where calls are expected
          </label>
        </li>}
        <li><span className="key-only"><span /><span className="symbol" aria-hidden="true"><svg width="26" height="26"><rect className="area-border" x="3" y="5" width="20" height="16" fill="none" /></svg></span>Edge of our road map. Routes end here</span></li>
        <li><span className="key-only"><span /><span className="symbol" aria-hidden="true"><span className="own-place" /></span>You, after “My location”</span></li>
      </ul>
      {hasBackground && (
        <label className="map-style">Background
          <select value={layers.style} onChange={(event) => layers.setStyle(event.target.value)}>
            {Object.entries(STYLES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
      )}
      {expected?.shown && expected.data && (
        <p className="muted">
          About {expected.data.callsPerHour.toFixed(1)} calls an hour from {expected.data.from}:00 to {expected.data.to}:00. The three busiest
          areas have a number. Learned from made-up calls.
        </p>
      )}
      <p className="muted">A number on an ambulance or patient means that several are close together. Click it to zoom in.</p>
    </details>
  );
}
