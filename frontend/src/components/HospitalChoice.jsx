import { useEffect, useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { describeBeds, describeHospitalAnswer, formatDuration, formatEstimate } from '../labels.js';

const REFRESH_MS = 5000;

/**
 * Which hospital a patient goes to, what that hospital said, and a list to choose another one.
 * @param {object} calls  with getHospitals(id) and changeHospital(id, { from, to }). Without them, only the text is shown
 */
export default function HospitalChoice({ calls, emergency, disabled, realOnly = false }) {
  const { id, hospitalId = null, hospitalName, hospitalAnswer, refusals = [] } = emergency;
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const { error, setError, attempt } = useAttempt();

  useEffect(() => {
    if (!open || disabled) return undefined;
    let active = true;
    const load = () => calls.getHospitals(id).then((list) => active && setOptions(list), (loadError) => active && setError(loadError.message));
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => { active = false; clearInterval(timer); };
  }, [calls, open, id, hospitalId, disabled, setError]);

  async function choose(to) {
    setBusy(true);
    if (await attempt(() => calls.changeHospital(id, { from: hospitalId, to }))) setOpen(false);
    setBusy(false);
  }
  const format = realOnly ? formatEstimate : formatDuration;
  const note = realOnly && describeHospitalAnswer(emergency);
  return (
    <div className="call-actions">
      <span className="call-place">
        <span className="muted">{hospitalName ?? 'Waiting for a suitable hospital bed'}</span>
        {calls.getHospitals && <button type="button" className="link" disabled={disabled} aria-expanded={open} onClick={() => { setOpen(!open); setOptions(null); }}>Change hospital</button>}
      </span>
      {note && <p className={hospitalAnswer?.accepted ? 'muted' : 'notice'} role={hospitalAnswer?.accepted === false ? 'alert' : undefined}>{note}</p>}
      {refusals.length > 0 && <span className="muted">Refused by: {refusals.map((refusal) => refusal.hospitalName).join(', ')}</span>}
      {open && !options && !error && <p className="muted" role="status">Loading…</p>}
      {open && options && (
        <ul className="options hospital-options">
          {options.map(({ hospitalId: to, name, seconds, suitable, refused, current, ...beds }) => (
            <li key={to}>
              <span>
                <strong>{name}</strong>
                <span className="muted">
                  {' '}{seconds === null ? 'Time unknown' : format(seconds)}. Beds: {describeBeds(beds)}{!suitable && '. No department for this patient'}{refused && '. Refused this patient'}
                </span>
              </span>
              {current ? <span className="muted">Chosen now</span> : <button type="button" disabled={disabled || busy} onClick={() => choose(to)}>Choose</button>}
            </li>
          ))}
        </ul>
      )}
      {open && realOnly && options && <p className="muted">Call the hospital first. Times are estimates.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
