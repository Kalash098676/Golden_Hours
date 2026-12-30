import { useEffect, useState } from 'react';

/** Draws where calls are expected in this part of the day, while it is switched on. */
export function useExpectedCalls({ live, cityMap, load, active, setError }) {
  const [data, setData] = useState(null);
  const [shown, setShown] = useState(false);
  const hour = Math.floor((live.sim?.clockSeconds ?? 0) / 3600);

  useEffect(() => {
    if (!active || !shown) return undefined;
    let current = true; // ignore this answer if a newer request has started
    load()
      .then((expected) => current && setData(expected))
      .catch((loadError) => current && setError(loadError.message));
    return () => { current = false; };
  }, [active, shown, load, setError, hour, live.sim?.dayType]);

  useEffect(() => { cityMap.current?.setExpectedCalls(shown ? data : null); }, [cityMap, shown, data]);

  return { data, shown, setShown };
}
