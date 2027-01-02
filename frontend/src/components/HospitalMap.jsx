import { useEffect, useRef, useState } from 'react';
import { getHospitalMap, getNetwork } from '../api/rest.js';
import { createCityMap } from '../map/cityMap.js';
import { describeTracking, ESTIMATED, SEVERITIES, TYPES } from '../labels.js';
import { useArea } from '../state/area.jsx';
import { SignalNote } from './MapState.jsx';
import TripLights, { TripLegs } from './TripLights.jsx';

const EVERY_MS = 1000;

/** The ambulances on their way to this hospital, with their roads and the simulated signals. Nothing of other hospitals. */
export default function HospitalMap() {
  const area = useArea();
  const element = useRef(null);
  const [view, setView] = useState(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    const map = createCityMap(element.current, { centre: area.centre, minZoom: 11, zoom: 14, overview: true, calm: true });
    let active = true;
    let timer;
    let shown = ''; // which ambulances are on the map
    let mapFile; // which roads are drawn
    async function update() {
      try {
        const next = await getHospitalMap();
        if (!active) return;
        const { hospital, ambulances, emergencies, signals, trips } = next;
        if (next.mapFile !== mapFile) { // the first time, and after the map was built again
          mapFile = next.mapFile;
          getNetwork().then((network) => active && map.setNetwork(network), () => {}); // without it, the map has no signals
        }
        const ids = JSON.stringify([ambulances.map(({ id }) => id), emergencies.map(({ id, severity, status }) => [id, severity, status]), trips.map(({ ambulanceId, toHospital }) => [ambulanceId, toHospital?.path.length])]);
        if (!shown) map.setHospitals([hospital]);
        if (ids !== shown) map.applySnapshot({ ambulances, emergencies, signals, trips, hospitals: [hospital] });
        else {
          map.applyState({ ambulances, signals });
          for (const { id, route } of ambulances) map.setRoute(id, route);
        }
        shown = ids;
        setView(next);
        setProblem('');
      } catch (error) {
        if (active) setProblem(error.message);
      }
      if (active) timer = setTimeout(update, EVERY_MS);
    }
    update();
    return () => { active = false; clearTimeout(timer); map.destroy(); };
  }, [area.centre]);

  return (
    <section>
      <h2>On the map</h2>
      {problem && <p className="error" role="alert">{problem} The map shows the last known places.</p>}
      <div className="hospital-map" ref={element} aria-label="Map of the ambulances on the way to you" />
      {area.signalCount !== null && <p className="muted"><SignalNote count={area.signalCount} /></p>}
      {view?.trips.map((trip) => {
        const ambulance = view.ambulances.find(({ id }) => id === trip.ambulanceId);
        const call = view.emergencies.find(({ id }) => id === trip.emergencyId);
        if (!ambulance || !call) return null;
        const tracking = describeTracking(ambulance);
        return (
          <article key={trip.ambulanceId} className="trip-card">
            <p><strong>{ambulance.code}</strong> <span className={`badge ${tracking.tone}`}>{tracking.text}</span> <span className="muted">{TYPES[call.type]}, {SEVERITIES[call.severity].toLowerCase()}</span></p>
            <TripLegs trip={trip} ambulance={ambulance} status={call.status} />
            <TripLights trip={trip} lights={ambulance.lights} />
          </article>
        );
      })}
      {view?.trips.length > 0 && <p className="muted">{ESTIMATED}</p>}
    </section>
  );
}
