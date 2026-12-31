import cost from '../data/cost.json';
import PriorityRequests from './PriorityRequests.jsx';
import { DECISION_ACTIONS, formatSimTime, SEVERITIES, SIGNAL_POLICY } from '../labels.js';

const THRESHOLDS = [10, 15, 30, 45, 60];
const { recommendedLead } = cost.driving.waits;

const describe = ({ code, severity, patientOnBoard }) =>
  `${code} (${SEVERITIES[severity].toLowerCase()}${patientOnBoard ? ', patient on board' : ''})`;

/** What the rules would ask from the next signal of an ambulance. */
const ADVICE = {
  FULL: 'Turn green early',
  LIMITED: 'Keep green if it is green',
  NONE: 'No change',
};

function Advice({ ambulances, junctions }) {
  const list = ambulances.filter(({ nextSignal, priority }) => nextSignal && ADVICE[priority]);
  return (
    <>
      <h3>Recommendations now</h3>
      {list.length === 0 && <p className="muted">None. They appear when an ambulance with a call is less than a minute from a signal.</p>}
      <ul className="cards">
        {list.map(({ id, code, priority, nextSignal: [junctionId, seconds] }) => (
          <li key={id}>
            <strong>{ADVICE[priority]}</strong>
            <span className="muted">{junctions.find((junction) => junction.id === junctionId)?.name ?? 'Next signal'}, for {code} in {seconds} s</span>
          </li>
        ))}
      </ul>
      <dl className="signal-kinds">
        <dt>On this map</dt><dd>Simulated lights follow these recommendations.</dd>
        <dt>In a real city</dt><dd>They would only be a request to the city's own system.</dd>
        <dt>Real signals</dt><dd>Not connected. That needs approval and equipment from the city.</dd>
      </dl>
    </>
  );
}

export default function CorridorPanel({ ambulances, junctions, sim, canAdmin, decisions, priority, disabled: offline, onChange }) {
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

      <Advice ambulances={ambulances} junctions={junctions} />

      {priority && <PriorityRequests {...priority} disabled={disabled} />}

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
