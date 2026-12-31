import { useEffect, useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { CANCEL_REASONS, DOUBTS, formatDuration, formatEstimate } from '../labels.js';

const REFRESH_MS = 3000; // ambulances move, so the times do too

/**
 * Until an ambulance reaches the patient, a dispatcher can send another one or cancel the call.
 * While it drives, other routes can be compared and chosen.
 * @param {object} calls  { getOptions(id), assign(id, { from, to }), getRoutes(id), chooseRoute(id, via), cancel(id, reason) },
 *   from the server or the demo
 * @param {(options: object[]) => void} onRoutes  draws routes on the map, an empty list removes them
 */
export default function CallActions({ calls, emergency: { id, ambulanceId, status }, disabled, onRoutes, onCorrect, realOnly = false, shadow = false }) {
  const format = realOnly ? formatEstimate : formatDuration;
  const [open, setOpen] = useState(null); // 'assign' | 'routes' | 'cancel'
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const { error, setError, attempt } = useAttempt();

  useEffect(() => {
    const ask = { assign: calls.getOptions, routes: calls.getRoutes }[open];
    if (!ask || disabled) return undefined;
    let active = true;
    const load = () => ask(id).then((list) => active && setOptions(list), (loadError) => active && setError(loadError.message));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [calls, open, id, ambulanceId, disabled, setError]);

  const routes = open === 'routes' ? options : null;
  useEffect(() => {
    if (!routes) return undefined;
    onRoutes(routes);
    return () => onRoutes([]);
  }, [routes, onRoutes]);

  const atWork = status === 'TO_PATIENT' || status === 'TO_HOSPITAL';
  function show(next) {
    setOpen(next === open ? null : next);
    setOptions(null);
    setError('');
  }

  async function act(action) {
    setBusy(true);
    const done = await attempt(action);
    setBusy(false);
    if (done) show(null);
  }

  return (
    <div className="call-actions">
      <div className="buttons">
        {!shadow && status !== 'TO_HOSPITAL' && (
          <button type="button" className={ambulanceId ? undefined : 'primary'} disabled={disabled} aria-expanded={open === 'assign'} onClick={() => show('assign')}>
            {ambulanceId ? 'Change ambulance' : 'Choose ambulance'}
          </button>
        )}
        {!shadow && atWork && <button type="button" disabled={disabled} aria-expanded={open === 'routes'} onClick={() => show('routes')}>Compare routes</button>}
        {!shadow && onCorrect && status !== 'TO_HOSPITAL' && <button type="button" disabled={disabled} onClick={() => { show(null); onCorrect(id); }}>Correct location</button>}
        {status !== 'TO_HOSPITAL' && <button type="button" disabled={disabled} aria-expanded={open === 'cancel'} onClick={() => show('cancel')}>Cancel call</button>}
      </div>
      {(open === 'assign' || open === 'routes') && !options && !error && <p className="muted" role="status">Loading…</p>}
      {open === 'assign' && options && (
        <ul className="options">
          {options.map(({ ambulanceId: to, code, seconds, current, recommended, otherHospital, doubt }) => (
            <li key={to}>
              <strong>{code}</strong>
              <span>{seconds === null ? 'Time unknown' : format(seconds)}{recommended && <span className="muted"> fastest</span>}{otherHospital && <span className="muted"> of another hospital</span>}{doubt && <span className="doubt"> {DOUBTS[doubt]}</span>}</span>
              {current ? <span className="muted">On its way</span> : (
                <button type="button" disabled={disabled || busy} onClick={() => act(() => calls.assign(id, { from: ambulanceId, to }))}>Send {code}</button>
              )}
            </li>
          ))}
          {!options.some(({ current }) => !current) && <li className="muted">No other ambulance is free now.</li>}
        </ul>
      )}
      {open === 'assign' && options?.length > 0 && <p className="muted">{realOnly ? 'Estimates. The real traffic is not known.' : 'Driving time in the traffic now, without red lights.'}</p>}
      {routes && (
        <>
          <ul className="options routes">
            {routes.map(({ via, seconds, meters, jam, signals, signalSeconds, current }, i) => (
              <li key={via ?? 'current'}>
                <strong>{i + 1}</strong>
                <span>
                  {format(seconds)}, {(meters / 1000).toFixed(1)} km
                  <span className="muted">
                    {signals === null ? '' : signals === 0 ? 'No signals' : `${signals} ${signals === 1 ? 'signal' : 'signals'}, about ${Math.round(signalSeconds)} s at red`}{jam && ', traffic jam'}
                  </span>
                </span>
                {current ? <span className="muted">Route now</span> : (
                  <button type="button" disabled={disabled || busy} onClick={() => act(() => calls.chooseRoute(id, via))}>Use route {i + 1}</button>
                )}
              </li>
            ))}
            {routes.length === 1 && <li className="muted">There is no other sensible route.</li>}
          </ul>
          <p className="muted">
            {realOnly ? 'Estimates. The real traffic is not known.'
              : 'Times are without red lights. The wait at red is an average from the signal timings. A critical patient gets green lights, so none is expected.'}
          </p>
        </>
      )}
      {open === 'cancel' && (
        <div className="buttons" role="group" aria-label="Why is this call cancelled?">
          {Object.entries(CANCEL_REASONS).map(([reason, label]) => (
            <button key={reason} type="button" disabled={disabled || busy} onClick={() => act(() => calls.cancel(id, reason))}>{label}</button>
          ))}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
