import { useEffect, useState } from 'react';
import { useAttempt } from '../hooks/useAttempt.js';
import { DISAGREE_REASONS, formatEstimate, LEVELS } from '../labels.js';

const PARTS = {
  ambulance: { question: 'Which ambulance did you send?', load: 'getOptions', key: 'ambulanceId', text: ({ code, busy, level }) => `${code}${level ? `, ${LEVELS[level].toLowerCase()}` : ''}${busy ? ' (has another call here)' : ''}`, save: 'assign' },
  hospital: { question: 'Which hospital does the patient go to?', load: 'getHospitals', key: 'hospitalId', text: ({ name }) => name, save: 'changeHospital' },
};

/** What was decided, and only then what GoldenHour would have done. */
function Compared({ part, decision, suggestion, disabled, onReason }) {
  const reasons = DISAGREE_REASONS[part];
  const name = suggestion?.code ?? suggestion?.name;
  if (decision.same === null) return <p className="muted">GoldenHour had no suggestion for the {part}.</p>;
  if (decision.same) return <p className="muted">GoldenHour would have chosen the same {part}.</p>;
  return (
    <>
      <p className="muted">GoldenHour would have chosen {name}{suggestion?.seconds != null && `, ${formatEstimate(suggestion.seconds)} of driving`}.</p>
      {decision.reason ? <p className="muted">Your reason: {reasons[decision.reason]}</p> : (
        <div role="group" aria-label={`Why a different ${part}?`}>
          <p>Why did you choose differently?</p>
          <div className="buttons">
            {Object.entries(reasons).map(([reason, label]) => <button key={reason} type="button" disabled={disabled} onClick={() => onReason(part, reason)}>{label}</button>)}
          </div>
        </div>
      )}
    </>
  );
}

function Part({ part, calls, emergency, current, canChange, disabled }) {
  const { question, load, key, text, save } = PARTS[part];
  const { id, decision, suggestion } = emergency;
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [chosen, setChosen] = useState('');
  const [late, setLate] = useState(false);
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  const asking = current === null || open;

  useEffect(() => {
    if (asking && canChange) attempt(async () => setOptions(await calls[load](id)));
  }, [asking, canChange, attempt, calls, load, id]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    if (await attempt(() => calls[save](id, { from: current, to: chosen, ...(part === 'ambulance' && { late }) }))) { setOpen(false); setChosen(''); }
    setBusy(false);
  }

  return (
    <>
      {decision?.[part] && <Compared part={part} decision={decision[part]} suggestion={suggestion?.[part]} disabled={disabled || busy} onReason={(which, reason) => attempt(() => calls.explain(id, { part: which, reason }))} />}
      {canChange && asking && (
        <form className="shadow-form" onSubmit={submit}>
          <label>{question}
            <select required value={chosen} onChange={({ target }) => setChosen(target.value)}>
              <option value="">Choose</option>
              {options.filter((option) => option[key] !== current).map((option) => <option key={option[key]} value={option[key]} disabled={option.busy}>{text(option)}</option>)}
              {part === 'ambulance' && <option value="outside">A vehicle that is not in GoldenHour</option>}
            </select>
          </label>
          {part === 'ambulance' && <label className="crew"><input type="checkbox" checked={late} onChange={({ target }) => setLate(target.checked)} />It left more than 2 minutes ago</label>}
          <button type="submit" className="primary" disabled={disabled || busy || !chosen}>Record</button>
        </form>
      )}
      {canChange && current !== null && <button type="button" className="link" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>{open ? 'Keep it' : `The ${part} has changed`}</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

/** Shadow mode: people have decided already, and this only records it. */
export default function ShadowCall({ calls, emergency, disabled }) {
  const { ambulanceId, hospitalId, hospitalName, status } = emergency;
  return (
    <div className="call-actions">
      <Part part="ambulance" calls={calls} emergency={emergency} current={ambulanceId ?? null} canChange={['WAITING', 'TO_PATIENT'].includes(status)} disabled={disabled} />
      {ambulanceId && hospitalName && <span className="muted">Hospital: {hospitalName}</span>}
      {ambulanceId && <Part part="hospital" calls={calls} emergency={emergency} current={hospitalId ?? null} canChange disabled={disabled} />}
    </div>
  );
}
