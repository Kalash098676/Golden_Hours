import { useState } from 'react';
import { reportMissedCall } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { MISSED_REASONS } from '../labels.js';

/** Shadow mode: a call that people handled without entering it. The report has to know about these too. */
export default function MissedCall({ disabled }) {
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState('');
  const [saved, setSaved] = useState(false);
  const { error, attempt } = useAttempt();

  async function submit(event) {
    event.preventDefault();
    const done = await attempt(() => reportMissedCall({ reason, ...(when && { at: new Date(when).toISOString() }) }));
    setSaved(done);
    if (done) { setReason(''); setWhen(''); }
  }
  return (
    <details className="missed-call">
      <summary>Note a call that was not entered</summary>
      <form className="shadow-form" onSubmit={submit}>
        <p className="muted">Write nothing about the patient. Only the time and the reason are saved.</p>
        <label>Why was it not entered?
          <select required value={reason} onChange={({ target }) => { setReason(target.value); setSaved(false); }}>
            <option value="">Choose</option>
            {Object.entries(MISSED_REASONS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
          </select>
        </label>
        <label>When did the call come in? Empty means now
          <input type="datetime-local" value={when} onChange={({ target }) => setWhen(target.value)} />
        </label>
        <button type="submit" disabled={disabled || !reason}>Save</button>
        {saved && <p role="status">Saved.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </details>
  );
}
