import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { borrowMap, getAreas, giveMapBack, uploadRoads } from '../api/rest.js';
import { createMapHelper } from '../maps/mapHelper.js';

const CHECK_MS = 5000;
const helper = createMapHelper({ borrowMap, uploadRoads, giveMapBack }); // one for the whole site

/** For admins: all areas, asked again and again, and the maps that this browser helps to build. */
export function useMaps() {
  const [areas, setAreas] = useState([]);
  const [error, setError] = useState('');
  const work = useSyncExternalStore(helper.subscribe, helper.get);
  const load = useCallback(async () => {
    try {
      const list = await getAreas();
      setAreas(list);
      setError('');
      helper.helpWith(list);
    } catch (failure) {
      setError(failure.message);
    }
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, CHECK_MS);
    return () => clearInterval(timer);
  }, [load, work.id]); // also right after a map is done
  return { areas, error, load, work, build: helper.build, waiting: areas.filter(({ status }) => ['PENDING', 'FAILED'].includes(status)).length };
}
