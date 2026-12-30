import cost from '../../data/cost.json';
import { SEVERITIES } from '../../labels.js';
import { SIGNAL_HELP } from './content.js';

const whole = Math.round;
const { waits, careful } = cost.bySeverity;

/** What each patient's priority saves, and what it costs everyone else. All numbers come from the cost experiment. */
export default function Severity() {
  return (
    <>
      <ul className="severity-cards">
        {waits.map(({ severity, policy }) => (
          <li key={severity} className={`severity-${severity}`} data-reveal style={{ '--turn': severity - 1 }}>
            <h3>{SEVERITIES[severity]}</h3>
            <p>{SIGNAL_HELP[severity]}</p>
            <dl>
              <div><dt>Ambulance saves</dt><dd>{whole(policy.saved.mean)} s</dd></div>
              <div><dt>All other drivers together</dt><dd>+{whole(policy.extraDelay.mean)} s <span>waiting</span></dd></div>
            </dl>
          </li>
        ))}
      </ul>
      <p className="small centred">
        Average per trip for {cost.patients} simulated patients, with assumed traffic. We assume that an ambulance without
        help stops at every red light. If its crew crosses red carefully instead, a critical trip saves only {whole(careful[0].policy.saved.mean)} s.
      </p>
    </>
  );
}
