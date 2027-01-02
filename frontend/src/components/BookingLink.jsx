import { useEffect, useState } from 'react';
import { getBookingLink, renewBookingLink } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import CopyButton from './CopyButton.jsx';
import RemoveButton from './RemoveButton.jsx';

const addressOf = (code) => `${window.location.origin}${window.location.pathname}#/book/${code}`;

/** The public page of this hospital, on which patients ask for an ambulance. */
export default function BookingLink() {
  const [code, setCode] = useState(undefined); // undefined: not known yet, null: none
  const { error, attempt } = useAttempt();
  useEffect(() => { attempt(async () => setCode((await getBookingLink()).code)); }, [attempt]);
  const renew = () => attempt(async () => setCode((await renewBookingLink()).code));
  return (
    <section>
      <h2>Booking page for patients <span className="tag">demo</span></h2>
      <p className="muted">Anyone with this link can ask for one of the ambulances of this simulation. No real ambulance comes.</p>
      {code && (
        <>
          <p><a className="booking-address" href={addressOf(code)} target="_blank" rel="noreferrer">{addressOf(code)}</a></p>
          <div className="buttons">
            <CopyButton label="Copy booking link" text={addressOf(code)} />
            <RemoveButton label="Make a new link" onConfirm={renew} />
          </div>
          <p className="muted">After a new link, the old one does not work any more.</p>
        </>
      )}
      {code === null && <button type="button" onClick={renew}>Make a booking link</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
