import { useEffect, useState } from 'react';
import { answerCall } from '../api/rest.js';
import { DECLINE_REASONS } from '../labels.js';
import { useAttempt } from '../hooks/useAttempt.js';

/** A new call: the crew takes it or says why not. The phone rings until then. */
export default function CallOffer({ text, job, siren, soundReady, stale, dispatchPhone }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  useEffect(() => {
    siren.start();
    return () => siren.stop();
  }, [siren, job.offer.at]);

  async function answer(accept, reason) {
    setBusy(true);
    if (accept) siren.stop(); // the crew has heard it
    await attempt(() => answerCall({ emergencyId: job.id, accept, reason }));
    setBusy(false);
  }

  return (
    <div className="offer" role="alert">
      <h3>{text.offerTitle}</h3>
      {stale ? <p><strong>{text.offerOffline}</strong></p> : asking ? (
        <>
          <p>{text.declineWhy}</p>
          {Object.keys(DECLINE_REASONS).map((reason) => <button key={reason} type="button" disabled={busy} onClick={() => answer(false, reason)}>{text.declineReasons[reason]}</button>)}
          <button type="button" onClick={() => setAsking(false)}>{text.back}</button>
        </>
      ) : (
        <>
          <p>{text.offerInfo}</p>
          <button type="button" className="accept" disabled={busy} onClick={() => answer(true)}>{text.accept}</button>
          <button type="button" disabled={busy} onClick={() => setAsking(true)}>{text.decline}</button>
        </>
      )}
      {!soundReady && <p className="muted">{text.soundOff}</p>}
      {error && <p className="error" role="alert">{text.notSaved} <span lang="en">{error}</span></p>}
      {(stale || error) && <CallDispatcher text={text} phone={dispatchPhone} />}
    </div>
  );
}

export function CallDispatcher({ text, phone }) {
  if (!phone) return null;
  return <a className="button call-dispatcher" href={`tel:${phone.replace(/[^\d+]/g, '')}`}>{text.callDispatcher}</a>;
}
