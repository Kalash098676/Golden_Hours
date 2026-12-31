import { DECLINE_REASONS } from '../labels.js';
import { useAttempt } from '../hooks/useAttempt.js';

const REASONS = { ...DECLINE_REASONS, no_answer: 'No answer' };

/** Only with real crews: has somebody taken the call, and who did not? */
export default function OfferState({ emergency: { id, status, offer, declined = [], askPerson }, codeOf, calls, disabled }) {
  const { error, attempt } = useAttempt();
  const waiting = status === 'TO_PATIENT' && offer && offer.acceptedAt === undefined;
  if (!offer && declined.length === 0) return null;
  return (
    <>
      {askPerson && status === 'WAITING' && <p className="notice" role="alert">No crew has taken this call. Choose an ambulance yourself, and phone its crew.</p>}
      {waiting && !offer.late && <p role="status">Waiting for the crew to accept.</p>}
      {waiting && offer.late && <p className="notice" role="alert">{offer.radio ? 'This crew has no phone with GoldenHour.' : 'The crew has not answered.'} Phone them now, or send another ambulance.</p>}
      {waiting && calls.accepted && <button type="button" disabled={disabled} onClick={() => attempt(() => calls.accepted(id, offer.ambulanceId))}>The crew said yes on the phone</button>}
      {!waiting && offer?.acceptedAt !== undefined && status === 'TO_PATIENT' && <span className="muted">Accepted by {offer.acceptedBy}</span>}
      {declined.length > 0 && <span className="muted">{declined.map(({ ambulanceId, reason }) => `${codeOf(ambulanceId)}: ${REASONS[reason] ?? reason}`).join('. ')}</span>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
