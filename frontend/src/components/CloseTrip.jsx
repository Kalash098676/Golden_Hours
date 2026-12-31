import { useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { CLOSE_OUTCOMES } from '../labels.js';

/** For a trip that cannot go on by itself after the patient was reached: a person has to find out and decide. */
export default function CloseTrip({ status, lost, hospital, disabled, onClose }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  if (!['ON_SCENE', 'TO_HOSPITAL'].includes(status) || (!lost && hospital)) return null;

  async function close(outcome) {
    setBusy(true);
    await attempt(() => onClose(outcome));
    setBusy(false);
  }
  return (
    <div className="notice" role="alert">
      <p>{lost ? 'The phone of this ambulance sends no location. Call the crew.' : 'No suitable hospital has a free bed. The ambulance is waiting with the patient.'}</p>
      <button type="button" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>Close this trip</button>
      {open && (
        <div className="buttons" role="group" aria-label="How did this trip end?">
          {Object.entries(CLOSE_OUTCOMES).map(([outcome, label]) => (
            <button key={outcome} type="button" disabled={disabled || busy} onClick={() => close(outcome)}>{label}</button>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
