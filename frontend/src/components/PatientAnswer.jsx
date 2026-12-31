import { useState } from 'react';
import { REFUSAL_REASONS } from '../labels.js';

/** A hospital says if it can take a patient. It can change its answer until the patient is there. */
export default function PatientAnswer({ accepted, onAnswer }) {
  const [refusing, setRefusing] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send(accept, reason) {
    setBusy(true);
    await onAnswer(accept, reason);
    setBusy(false);
    setRefusing(false);
  }
  if (refusing) {
    return (
      <div className="buttons" role="group" aria-label="Why can you not take this patient?">
        {Object.entries(REFUSAL_REASONS).map(([reason, label]) => <button key={reason} type="button" disabled={busy} onClick={() => send(false, reason)}>{label}</button>)}
        <button type="button" onClick={() => setRefusing(false)}>Back</button>
      </div>
    );
  }
  return (
    <div className="buttons">
      {accepted === null ? null : <span className={`badge ${accepted ? 'badge-green' : 'badge-amber'}`}>{accepted ? 'Accepted' : 'Refused, the dispatcher decides'}</span>}
      {accepted !== true && <button type="button" className="primary" disabled={busy} onClick={() => send(true)}>Accept</button>}
      {accepted !== false && <button type="button" disabled={busy} onClick={() => setRefusing(true)}>Refuse</button>}
    </div>
  );
}
