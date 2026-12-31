import { useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { CLOSE_OUTCOMES, CLOSE_REASONS } from '../labels.js';

/**
 * For a trip that cannot go on by itself after the patient was reached: a person has to find out and decide.
 * With real ambulances every such trip can be closed, but one that seems normal needs a reason.
 */
export default function CloseTrip({ status, lost, hospital, disabled, onClose, realOnly = false }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const { error, attempt } = useAttempt();
  const normal = !lost && Boolean(hospital);
  if (!['ON_SCENE', 'TO_HOSPITAL'].includes(status) || (normal && !realOnly)) return null;

  async function close(outcome) {
    setBusy(true);
    await attempt(() => onClose(outcome, normal ? reason : undefined));
    setBusy(false);
  }
  return (
    <div className={normal ? 'call-actions' : 'notice'} role={normal ? undefined : 'alert'}>
      {!normal && <p>{lost ? 'The phone of this ambulance sends no location. Call the crew.' : 'No suitable hospital has a free bed. The ambulance is waiting with the patient.'}</p>}
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>Close this trip</button>
      {open && normal && (
        <label>
          Call the crew first. Why do you close it?
          <select value={reason} onChange={(event) => setReason(event.target.value)}>
            <option value="" disabled>Choose a reason</option>
            {Object.entries(CLOSE_REASONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      )}
      {open && (
        <div className="buttons" role="group" aria-label="How did this trip end?">
          {Object.entries(CLOSE_OUTCOMES).map(([outcome, label]) => (
            <button key={outcome} type="button" disabled={disabled || busy || (normal && !reason)} onClick={() => close(outcome)}>{label}</button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
