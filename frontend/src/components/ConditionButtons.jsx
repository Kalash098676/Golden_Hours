import { useState } from 'react';
import { CRITICAL_REASONS } from '../driverText.js';
import { useAttempt } from '../hooks/useAttempt.js';

/**
 * Three large buttons for the driver. Raising to critical first asks for a reason.
 * @param {number|null} current  the severity now, or null for a patient who was just found
 * @param {boolean} confirmed    a driver has already confirmed it
 * @param {(severity: number, reason: string|null) => Promise} onChoose
 */
export default function ConditionButtons({ text, current = null, confirmed = false, onChoose }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();

  async function choose(severity, reason = null) {
    if (severity === 1 && current !== 1 && !reason) {
      setAsking(true);
      return;
    }
    setBusy(true);
    if (await attempt(() => onChoose(severity, reason))) setAsking(false);
    setBusy(false);
  }

  return (
    <div className="condition">
      {error && <p className="error" role="alert">{text.notSaved} <span lang="en">{error}</span></p>}
      {asking ? (
        <>
          <h3 id="why-critical">{text.whyCritical}</h3>
          <div className="condition-choices" role="group" aria-labelledby="why-critical">
            {CRITICAL_REASONS.map((reason) => (
              <button key={reason} type="button" className="severity-1" disabled={busy} onClick={() => choose(1, reason)}>{text.reasons[reason]}</button>
            ))}
            <button type="button" className="condition-back" disabled={busy} onClick={() => setAsking(false)}>{text.back}</button>
          </div>
        </>
      ) : (
        <div className="condition-choices" role="group" aria-label={text.condition}>
          {[1, 2, 3].map((severity) => (
            <button key={severity} type="button" className={`severity-${severity}`} disabled={busy}
              aria-pressed={current === null ? undefined : confirmed && current === severity} onClick={() => choose(severity)}>
              {text.severities[severity]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
