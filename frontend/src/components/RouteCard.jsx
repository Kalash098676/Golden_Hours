import { describeAmbulance, formatDuration, formatEstimate, SEVERITIES, TYPES } from '../labels.js';

const HELP = { FULL: 'Lights turn green early', LIMITED: 'Green lights are kept', NONE: 'No priority', OFF: 'Switched off' };

/** The trip of the ambulance that the map follows. */
export default function RouteCard({ ambulance, emergencies, junctions, onClose, realOnly = false }) {
  const { code, emergencyId, status, etaSeconds, metersLeft, nextSignal, jamAhead, priority, location, noRoute } = ambulance;
  const emergency = emergencies.find(({ id }) => id === emergencyId);
  const patient = emergency && `${TYPES[emergency.type]}, ${SEVERITIES[emergency.severity].toLowerCase()}`;
  const signal = nextSignal && junctions.find(({ id }) => id === nextSignal[0])?.name;
  return (
    <section className="route-card" aria-label={`Trip of ${code}`}>
      <div className="card-title">
        <h2>{code} <span className="muted">{describeAmbulance(ambulance)}</span></h2>
        <button type="button" onClick={onClose} aria-label="Close and stop following">×</button>
      </div>
      {etaSeconds != null && (
        <p className="route-eta"><strong>{realOnly ? formatEstimate(etaSeconds) : formatDuration(etaSeconds)}</strong> {metersLeft != null && `${(metersLeft / 1000).toFixed(1)} km left`}</p>
      )}
      {noRoute && <p className="route-jam">No route available. The ambulance is outside our road map, or its place is not known.</p>}
      <dl>
        {patient && <><dt>Patient</dt><dd>{patient}</dd></>}
        {emergency && <><dt>Drives to</dt><dd>{status === 'TO_HOSPITAL' ? emergency.hospitalName : 'The patient'}</dd></>}
        {emergency && HELP[priority] && <><dt>Signals</dt><dd>{HELP[priority]}</dd></>}
        {signal && <><dt>Next signal</dt><dd>{signal}, in {nextSignal[1]} s</dd></>}
        <dt>Moved by</dt><dd>{location === 'GPS' || location === 'LOST' ? 'A phone or a GPS tracker' : 'The simulation'}</dd>
      </dl>
      {jamAhead && <p className="route-jam">Traffic jam on the route</p>}
      {etaSeconds != null && <p className="muted">{realOnly ? 'An estimate. The real traffic is not known.' : 'Without red lights.'}</p>}
    </section>
  );
}
