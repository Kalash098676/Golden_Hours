import { WAYS } from '../labels.js';

const MOST = 5; // the next ones matter, the others are on the map
const DEFAULT_TEXT = {
  lights: 'Signals ahead', simulated: 'Simulated', noLights: 'No traffic signal from OpenStreetMap is on this road.', forYou: 'for this ambulance',
  colours: { GREEN: 'Green', YELLOW: 'Yellow', RED: 'Red' }, in: (seconds) => `in ${seconds} s`, more: (count) => `and ${count} more`, later: (count) => `${count} more on the way to the hospital`,
};

/**
 * Every signal on the road ahead, with its light now. They are all simulated, and the title says so.
 * @param {object} trip      from the server, see backend/src/core/tripView.js
 * @param {Array[]} [lights]  [junction id, seconds, colour, held for this ambulance], the nearest first
 */
export default function TripLights({ trip, lights = [], text = DEFAULT_TEXT }) {
  const nameOf = new Map(trip.signals.map(({ id, name }) => [id, name]));
  const known = lights.filter(([id]) => nameOf.has(id)); // a new route can arrive a moment before its names
  return (
    <div className="trip-lights">
      <h3>{text.lights} <span className="tag">{text.simulated}</span></h3>
      {trip.signals.length === 0 ? <p className="muted">{text.noLights}</p> : (
        <ol>
          {known.slice(0, MOST).map(([id, seconds, colour, held]) => (
            <li key={id}>
              <span className={`light light-${colour.toLowerCase()}`} aria-hidden="true" />
              <span lang="en">{nameOf.get(id)}</span>
              <span className="muted">{text.colours[colour]}{held && colour === 'GREEN' && ` ${text.forYou}`}, {text.in(seconds)}</span>
            </li>
          ))}
        </ol>
      )}
      {known.length > MOST && <p className="muted">{text.more(known.length - MOST)}</p>}
      {trip.laterSignals.length > 0 && <p className="muted">{text.later(trip.laterSignals.length)}</p>}
    </div>
  );
}

/** Both parts of the way, by road: to the patient, then to the hospital. */
export function TripLegs({ trip, ambulance, status, text = WAYS }) {
  const km = (meters) => `${(meters / 1000).toFixed(1)} km`;
  const minutes = (seconds) => `~${Math.max(1, Math.round(seconds / 60))} min`;
  const old = ambulance.location === 'LOST'; // what is left is not known any more
  return (
    <dl className="trip-legs">
      {status === 'TO_PATIENT' && <div><dt>{text.toPatient}</dt><dd>{old || ambulance.metersLeft == null ? '–' : `${km(ambulance.metersLeft)}, ${minutes(ambulance.etaSeconds)}`}</dd></div>}
      {status === 'TO_HOSPITAL' && <div><dt>{text.toHospital}</dt><dd>{old || ambulance.metersLeft == null ? '–' : `${km(ambulance.metersLeft)}, ${minutes(ambulance.etaSeconds)}`}</dd></div>}
      {trip?.toHospital && <div><dt>{text.toHospital}</dt><dd>{km(trip.toHospital.meters)}, {minutes(trip.toHospital.seconds)}</dd></div>}
    </dl>
  );
}
