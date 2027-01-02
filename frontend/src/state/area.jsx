// The service area of whoever is logged in. Every map below starts there.

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { chooseArea, getChosenArea } from '../api/area.js';
import { getArea } from '../api/rest.js';
import { MapState } from '../components/MapState.jsx';
import { DEFAULT_CENTRE } from '../map/defaultArea.js';

// Until the server has said more, and for the public demo.
const BUILT_IN = { id: null, name: 'Indiranagar, Bengaluru', centre: DEFAULT_CENTRE, bbox: null, status: 'READY', hasPredictions: true, signalCount: null };
const AreaContext = createContext(BUILT_IN);
const ASK_AGAIN_MS = 4000;

export const useArea = () => useContext(AreaContext);

/** Shows its content as soon as the map of the area is ready. */
export function AreaGate({ children }) {
  const [area, setArea] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setArea(await getArea());
      setError('');
    } catch (failure) {
      if (failure.code === 'NO_AREA' && getChosenArea()) { chooseArea(null); return; } // asked again below
      if (failure.status === 404 && failure.code === 'NOT_FOUND') setArea(BUILT_IN); // the server is older than this page
      else setError(failure.message);
    }
  }, []);

  const isReady = area?.status === 'READY';
  useEffect(() => {
    if (isReady) return undefined;
    load();
    const timer = setInterval(load, ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [isReady, load]);

  if (!area) {
    return <main className="page">{error ? <p className="error" role="alert">{error} Trying again…</p> : <p className="muted" role="status">Loading…</p>}</main>;
  }
  if (!isReady) return <main className="page"><h1>{area.name}</h1><MapState map={area} /></main>;
  return <AreaContext.Provider value={area}>{children}</AreaContext.Provider>;
}
