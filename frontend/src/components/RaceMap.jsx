import { useEffect, useRef } from 'react';
import { formatDuration, STATUSES } from '../labels.js';
import TripSteps from './TripSteps.jsx';
import { createCityMap } from '../map/cityMap.js';

const EMPTY = { ambulances: [], emergencies: [], hospitals: [], signals: [] };

/** One side of the race. "side" is null before the race starts. */
export default function RaceMap({ title, side, raceId, network, place, onPick }) {
  const element = useRef(null);
  const map = useRef(null);
  const pick = useRef(onPick);
  const drawn = useRef({ raceId: null, status: null });
  useEffect(() => { pick.current = onPick; });

  useEffect(() => {
    map.current = createCityMap(element.current, {
      onClick: (position) => pick.current(position),
      zoom: 14, // shows the whole area on a small map
      wheelZoom: false, // the wheel scrolls the page here
    });
    drawn.current = { raceId: null, status: null };
    return () => map.current.destroy();
  }, []);

  useEffect(() => { if (network) map.current.setNetwork(network); }, [network]);
  useEffect(() => { map.current.setPin(place); }, [place]);

  useEffect(() => {
    if (!side) {
      map.current.applySnapshot(EMPTY);
      drawn.current = { raceId: null, status: null };
      return;
    }
    const { ambulance, emergency, signals } = side;
    if (!ambulance) return;
    if (drawn.current.raceId !== raceId) {
      map.current.applySnapshot({ ...EMPTY, ambulances: [ambulance], emergencies: emergency ? [emergency] : [], signals });
    } else {
      map.current.applyState({ ambulances: [ambulance], signals });
      // Routes and patients change only when the ambulance changes state.
      if (drawn.current.status !== ambulance.status) {
        map.current.setRoute(ambulance.id, ambulance.route);
        if (emergency) map.current.setEmergency(emergency);
      }
    }
    drawn.current = { raceId, status: ambulance.status };
  }, [side, raceId]);

  const { result, ambulance, emergency } = side ?? {};
  const atRed = result?.secondsAtRed ?? emergency?.secondsAtRed ?? 0;
  let status = 'Ready';
  if (result) status = 'Arrived at hospital';
  else if (ambulance?.atRed) status = 'Waiting at red';
  else if (ambulance) status = STATUSES[ambulance.status];

  return (
    <section className={`race-side ${result ? 'arrived' : ''}`}>
      <div className="race-heading">
        <h2>{title}</h2>
        <span className="clock">{formatDuration(result?.totalSeconds ?? side?.simTime ?? 0)}</span>
        <span>{status}</span>
        <span className="muted">Waited at red: {formatDuration(atRed)}</span>
      </div>
      <TripSteps status={result ? 'COMPLETED' : ambulance?.status} />
      <div className="map" ref={element} aria-label={`Map: ${title}`} />
    </section>
  );
}
