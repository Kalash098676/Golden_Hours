import { useEffect, useState } from 'react';
import { chooseArea, getChosenArea } from '../api/area.js';
import { getAreas } from '../api/rest.js';

const CHECK_MS = 60_000; // a new map may be ready now

/** For admins: which hospital's area all pages show. Hidden while there is only the built-in one. */
export default function AreaChoice({ onChange }) {
  const [areas, setAreas] = useState([]);
  useEffect(() => {
    const load = () => getAreas().then((list) => setAreas(list.filter(({ status }) => status === 'READY')), () => {}); // tried again later
    load();
    const timer = setInterval(load, CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  if (areas.length < 2) return null;
  const builtIn = areas.find(({ hasPredictions }) => hasPredictions);
  return (
    <label className="area-choice"><span className="word">Area</span>
      <select value={getChosenArea() ?? builtIn?.id} onChange={({ target: { value } }) => { chooseArea(value === builtIn?.id ? null : value); onChange(value); }}>
        {areas.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}
