import cost from '../data/cost.json';
import { DECISION_ACTIONS, formatSimTime, SEVERITIES, SIGNAL_POLICY } from '../labels.js';

const THRESHOLDS = [10, 15, 30, 45, 60];
const { recommendedLead } = cost.driving.waits;

const describe = ({ code, severity, patientOnBoard }) =>
  `${code} (${SEVERITIES[severity].toLowerCase()}${patientOnBoard ? ', patient on board' : ''})`;

export default function CorridorPanel({ sim, canAdmin, decisions, disabled: offline, onChange }) {
  const disabled = offline || !canAdmin; // dispatchers can see the settings but not change them
  const threshold = sim?.corridorThreshold ?? recommendedLead;
  // The API accepts other values too, so make sure the current one is listed.
  const options = [...new Set([...THRESHOLDS, threshold])].sort((a, b) => a - b);

  return (
    <section>
      <h2>Green corridor</h2>
      <label className="toggle">
        <input
          type="checkbox"
          checked={sim?.corridorEnabled ?? false}
          disabled={disabled}
          onChange={(event) => onChange({ corridorEnabled: event.target.checked })}
        />
        Signals help ambulances with a patient
      </label>
      <dl className="policy">
        {Object.entries(SIGNAL_POLICY).map(([severity, text]) => (
          <div key={severity}><dt className={`severity severity-${severity}`}>{SEVERITIES[severity]}</dt><dd>{text}</dd></div>
        ))}
      </dl>
      <label className="threshold">
        Signals react when it arrives within
        <select
          value={threshold}
          disabled={disabled}
          onChange={(event) => onChange({ corridorThreshold: Number(event.target.value) })}
        >
          {options.map((seconds) => <option key={seconds} value={seconds}>{seconds} s</option>)}
        </select>
      </label>
      <p className="muted">
        In our experiment, {recommendedLead} s saved almost as much time as 30 s and held up other drivers much less.
      </p>

      <h3>Signal conflicts</h3>
      {decisions.length === 0 && <p className="muted">None yet. They appear when two ambulances need different greens.</p>}
      <ul className="cards">
        {decisions.map(({ id, junctionName, simTime, winner, loser, reason, action }) => (
          <li key={id}>
            <span className="muted">{formatSimTime(simTime)}, {junctionName}</span>
            <strong>{describe(winner)} goes before {describe(loser)}</strong>
            <span>Reason: {reason}</span>
            <span className="muted">{DECISION_ACTIONS[action]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
