import { useEffect, useState } from 'react';

/**
 * Loads the coverage again whenever something that affects it changes, and
 * draws the chosen view: 'off', 'now' or 'planned'.
 */
export function useCoverage({ live, cityMap, load, active, setError }) {
  const [data, setData] = useState(null);
  const [view, setView] = useState('off');
  const hour = Math.floor((live.sim?.clockSeconds ?? 0) / 3600);
  const fleet = live.ambulances.map(({ id, status, etaSeconds }) => `${id} ${status} ${etaSeconds != null}`).join();

  useEffect(() => {
    if (!active || !fleet) return undefined;
    let current = true; // ignore this answer if a newer request has started
    load()
      .then((coverage) => current && setData(coverage))
      .catch((loadError) => current && setError(loadError.message));
    return () => { current = false; };
  }, [active, load, setError, fleet, hour, live.sim?.dayType, live.congestion]);

  useEffect(() => {
    cityMap.current?.setCoverage(view === 'off' ? null : data?.[view]);
  }, [cityMap, view, data]);

  return { data, view, setView };
}
