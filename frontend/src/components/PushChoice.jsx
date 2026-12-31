import { useEffect, useState } from 'react';
import { savePush } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { pushState, turnOnPush } from '../pushAlerts.js';

/** Whether this phone also rings when it is locked. Shown only if the server can send such alerts. */
export default function PushChoice({ text, pushKey }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  useEffect(() => { pushState(pushKey).then(setState, () => setState('unsupported')); }, [pushKey]);
  if (!pushKey || !state) return null;
  if (state !== 'off') return <p className={state === 'on' ? 'muted' : 'notice'}>{{ on: text.pushOn, blocked: text.pushBlocked, unsupported: text.pushMissing }[state]}</p>;
  return (
    <div className="notice">
      <p>{text.pushOff}</p>
      <button type="button" className="primary" disabled={busy} onClick={async () => {
        setBusy(true);
        await attempt(async () => setState(await turnOnPush(pushKey, savePush)));
        setBusy(false);
      }}>{text.pushAsk}</button>
      {error && <p className="error" role="alert">{text.notSaved} <span lang="en">{error}</span></p>}
    </div>
  );
}
