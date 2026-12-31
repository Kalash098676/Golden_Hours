import { useMemo, useState } from 'react';
import { SEVERITIES, TYPES } from '../labels.js';
import { findPlaces, formatMeters, KINDS, metersOutside } from '../map/places.js';
import { askOwnPlace } from '../ownPlace.js';
import Icon from './Icon.jsx';

const MAX_RECENT = 4;

/**
 * Search and tools on top of the map.
 * @param {{ places: object[], roads: number[][][] } | null} city  null while it loads
 * @param {(id: string) => void} onAmbulance  keeps the map on this ambulance
 * @param {() => void} onLeave  the map goes somewhere else, so it stops following
 */
export default function MapTools({ cityMap, city, ambulances, emergencies, onAmbulance, onLeave }) {
  const [text, setText] = useState('');
  const [recent, setRecent] = useState([]); // only until the page closes, and never a patient
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(null);
  const [note, setNote] = useState(null); // { text, isProblem }
  const [ruler, setRuler] = useState(null); // { meters, points }
  const [asking, setAsking] = useState(false);

  const found = useMemo(() => (city ? findPlaces(text, [
    ...ambulances.map(({ id, code, position }) => ({ kind: 'ambulance', id, name: code, position })),
    ...emergencies.map(({ id, type, severity, position }) => ({ kind: 'patient', id, name: `${SEVERITIES[severity]} ${TYPES[type].toLowerCase()}`, position })),
    ...city.places,
  ]) : []), [text, city, ambulances, emergencies]);
  const typed = text.trim().length >= 2 && text !== chosen?.name;
  const list = typed ? found : text ? [] : recent;

  function choose(place) {
    setOpen(false);
    setText(place.name);
    setChosen(place);
    if (place.kind !== 'patient' && place.kind !== 'ambulance') setRecent((old) => [place, ...old.filter(({ id, kind }) => id !== place.id || kind !== place.kind)].slice(0, MAX_RECENT));
    if (place.kind === 'ambulance') {
      cityMap.current.setFoundPlace(null);
      onAmbulance(place.id);
      return;
    }
    onLeave();
    cityMap.current.setFoundPlace(place);
    cityMap.current.showPlace(place.position);
  }

  function clear() {
    setText('');
    setChosen(null);
    setOpen(false);
    cityMap.current.setFoundPlace(null);
  }

  async function findMe() {
    setAsking(true);
    setNote(null);
    try {
      const place = await askOwnPlace();
      const outside = metersOutside(place.position, city?.roads ?? []);
      onLeave();
      cityMap.current.setOwnPlace(place);
      cityMap.current.showPlace(place.position);
      setNote({ text: `You are here, exact to about ${formatMeters(place.accuracy)}.${outside > 300 && Number.isFinite(outside) ? ` This is ${formatMeters(outside)} outside the area with our roads. Ambulances and routes work only there.` : ''} Only you see this.` });
    } catch (error) {
      setNote({ text: error.message, isProblem: true });
    }
    setAsking(false);
  }

  function toggleRuler() {
    cityMap.current.measure(ruler ? null : (meters, points) => setRuler({ meters, points }));
    setRuler(ruler ? null : { meters: 0, points: 0 });
    setNote(null);
  }

  const onKeyDown = (event) => {
    if (event.key === 'Escape') setOpen(false);
    if (event.key === 'Enter') {
      event.preventDefault();
      if (list[0]) choose(list[0]);
    }
  };

  return (
    <div className="map-tools" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="map-search">
        <Icon name="search" />
        <input
          type="text" role="searchbox" aria-label="Search the map" placeholder="Hospital, street, ambulance…" value={text} autoComplete="off" maxLength="80"
          onChange={(event) => { setText(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
        />
        {text && <button type="button" onClick={clear} aria-label="Clear the search">×</button>}
      </div>
      <div className="map-buttons">
        <button type="button" onClick={findMe} disabled={asking}>{asking ? 'Asking…' : 'My location'}</button>
        <button type="button" onClick={() => { onLeave(); cityMap.current.showCity(); }}>All vehicles</button>
        <button type="button" disabled={emergencies.length === 0} onClick={() => { onLeave(); cityMap.current.showEmergencies(); }}>Emergencies</button>
        <button type="button" onClick={toggleRuler} aria-pressed={ruler !== null}>Measure</button>
      </div>
      {open && list.length > 0 && (
        <ul className="map-results" aria-label={typed ? 'Found places' : 'Recent places'}>
          {list.map((place) => (
            <li key={`${place.kind} ${place.id}`}><button type="button" onClick={() => choose(place)}><strong>{place.name}</strong> <span className="muted">{KINDS[place.kind]}</span></button></li>
          ))}
        </ul>
      )}
      {open && typed && found.length === 0 && <p className="map-note" role="status">Nothing found. The search knows only the hospitals, streets, junctions and ambulances of this map. Coordinates such as 12.978, 77.641 work too.</p>}
      {ruler && <p className="map-note" role="status">{ruler.points < 2 ? 'Click two or more points on the map.' : <><strong>{formatMeters(ruler.meters)}</strong> in a straight line, not along roads.</>}</p>}
      {note && <p className={`map-note ${note.isProblem ? 'problem' : ''}`} role="status">{note.text} <button type="button" className="link" onClick={() => { setNote(null); if (!note.isProblem) cityMap.current.setOwnPlace(null); }}>{note.isProblem ? 'Close' : 'Remove'}</button></p>}
    </div>
  );
}
