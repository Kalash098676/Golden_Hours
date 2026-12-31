import { useCallback, useState } from 'react';

const ALL = { free: true, busy: true, patients: true, hospitals: true, signals: true, routes: true, jams: true };

/** Which kinds of things the map shows. */
export function useMapLayers(cityMap) {
  const [shown, setShown] = useState(ALL);
  const show = useCallback((layer, visible) => {
    setShown((old) => ({ ...old, [layer]: visible }));
    cityMap.current.setVisible(layer, visible);
  }, [cityMap]);
  const showAll = useCallback(() => Object.keys(ALL).forEach((layer) => show(layer, true)), [show]);
  const [style, setStyleState] = useState('calm');
  const setStyle = useCallback((next) => {
    setStyleState(next);
    cityMap.current.setStyle(next);
  }, [cityMap]);
  return { shown, show, showAll, style, setStyle };
}
