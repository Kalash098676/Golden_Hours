import { useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { describeWalk, PLACE_LABELS } from '../labels.js';
import PatientPlace from './PatientPlace.jsx';
import RemoveButton from './RemoveButton.jsx';

/**
 * The exact place of a real patient. The server sends it only when asked, and writes down who looked.
 * @param {(id: string) => Promise<object>} onLook  gives { place, pin, pinMeters }
 * @param {(id: string) => Promise<void>} [onErase]  only for admins, and only for closed calls
 */
export default function HiddenPlace({ id, onLook, onErase, onShow, disabled, booked = false }) {
  const [found, setFound] = useState(null);
  const [erased, setErased] = useState(false);
  const { error, attempt } = useAttempt();
  if (erased) return <span className="muted">The exact place was deleted.</span>;
  const look = async () => { const answer = await attempt(() => onLook(id)); if (answer) setFound(answer); };
  return (
    <div className="call-actions">
      {found && <PatientPlace emergency={found} labels={PLACE_LABELS} describeWalk={describeWalk} />}
      <span className="buttons">
        {!found && <button type="button" disabled={disabled} onClick={look}>{booked ? 'Show phone number and exact place' : 'Show address and exact place'}</button>}
        {found?.pin && <button type="button" onClick={() => onShow(found.pin)}>Exact place on map</button>}
        {onErase && <RemoveButton label="Delete exact place" onConfirm={async () => { if (await attempt(() => onErase(id))) setErased(true); }} />}
      </span>
      {!found && <span className="muted">Your name is written down when you look.</span>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
