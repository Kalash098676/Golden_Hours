import { useMemo } from 'react';
import TripLights, { TripLegs } from './TripLights.jsx';
import { streetAt } from '../map/places.js';
import { describeAmbulance, describeDirection, describeTracking, ESTIMATED, formatDuration, formatEstimate, PRIORITY_STATES, SEVERITIES, TYPES } from '../labels.js';

const HELP = { FULL: 'Lights turn green early', LIMITED: 'Green lights are kept', NONE: 'No priority', OFF: 'Switched off' };

/** The trip of the ambulance that the map follows. */
export default function RouteCard({ ambulance, emergencies, junctions, onClose, realOnly = false, city = null, requests = [], trip = null }) {
  const { code, emergencyId, status, etaSeconds, metersLeft, nextSignal, jamAhead, priority, noRoute, gps, routeMeters, position } = ambulance;
  const isUnknown = realOnly && !ambulance.location; // a real vehicle that has sent nothing yet
  const tracking = isUnknown ? { text: 'NO LOCATION', tone: 'badge-amber', detail: 'Nothing was received yet.' } : describeTracking(ambulance);
  const place = position?.map((value) => value.toFixed(4)).join(); // about 10 metres: no need to look again for less
  const street = useMemo(() => (city && place ? streetAt(place.split(',').map(Number), city) : null), [city, place]);
  const request = !realOnly && emergencyId ? requests.find((item) => item.ambulanceId === ambulance.id && item.emergencyId === emergencyId && item.junctionId === nextSignal?.[0]) : null;
  const done = routeMeters > 0 && metersLeft != null ? Math.round(100 * (1 - metersLeft / routeMeters)) : null;
  const speed = gps ? gps.speedKmh : isUnknown || ambulance.location === 'LOST' || ambulance.location === 'GPS' ? null : ambulance.speedKmh;
  const emergency = emergencies.find(({ id }) => id === emergencyId);
  const patient = emergency && `${TYPES[emergency.type]}, ${SEVERITIES[emergency.severity].toLowerCase()}`;
  const signal = nextSignal && junctions.find(({ id }) => id === nextSignal[0])?.name;
  return (
    <section className="route-card" aria-label={`Trip of ${code}`}>
      <div className="card-title">
        <h2>{code} <span className="muted">{describeAmbulance(ambulance)}</span></h2>
        <button type="button" onClick={onClose} aria-label="Close and stop following">×</button>
      </div>
      <p className="tracking"><span className={`badge ${tracking.tone}`}>{tracking.text}</span> <span className="muted">{tracking.detail}</span></p>
      {etaSeconds != null && (
        <p className="route-eta">{ambulance.location === 'LOST' && <span className="muted">Before the signal was lost: </span>}<strong>{realOnly ? formatEstimate(etaSeconds) : formatDuration(etaSeconds)}</strong> {metersLeft != null && `${(metersLeft / 1000).toFixed(1)} km left`}</p>
      )}
      {done !== null && <div className="route-progress"><progress max="100" value={done} aria-label="Part of this route that is done" /> <span>{done}%</span></div>}
      {noRoute && <p className="route-jam">No route available. The ambulance is outside our road map, or its place is not known.</p>}
      {trip && emergency && <TripLegs trip={trip} ambulance={ambulance} status={emergency.status} />}
      <dl>
        {patient && <><dt>Patient</dt><dd>{patient}</dd></>}
        {emergency && <><dt>Drives to</dt><dd>{status === 'TO_HOSPITAL' ? emergency.hospitalName : 'The patient'}</dd></>}
        {emergency && HELP[priority] && <><dt>Signals</dt><dd>{HELP[priority]}</dd></>}
        {request && <><dt>Request</dt><dd>{PRIORITY_STATES[request.state][0]} (simulated)</dd></>}
        {signal && <><dt>Next signal</dt><dd>{signal}, in {nextSignal[1]} s</dd></>}
        {emergency?.offer && status === 'TO_PATIENT' && <><dt>Crew</dt><dd>{emergency.offer.acceptedAt === undefined ? 'Has not answered yet' : `Accepted by ${emergency.offer.acceptedBy}`}</dd></>}
        {street && <><dt>{ambulance.location === 'LOST' ? 'Last near' : 'Near'}</dt><dd>{street}</dd></>}
        {!isUnknown && position && <><dt>Position</dt><dd>{position.map((value) => value.toFixed(5)).join(', ')}</dd></>}
        {speed != null && <><dt>Speed</dt><dd>{Math.round(speed)} km/h{gps?.heading != null && speed >= 5 && `, to the ${describeDirection(gps.heading)}`}</dd></>}
        {gps && <><dt>Exact to</dt><dd>About {gps.accuracy} m</dd></>}
      </dl>
      {trip && <TripLights trip={trip} lights={ambulance.lights} />}
      {jamAhead && <p className="route-jam">Traffic jam on the route</p>}
      {etaSeconds != null && <p className="muted">{realOnly ? 'An estimate. The real traffic is not known.' : `${ESTIMATED} Red lights are not counted.`}</p>}
    </section>
  );
}
