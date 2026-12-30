import days from '../../data/days.json';
import planner from '../../data/planner.json';
import { METHODS } from '../../dayStudy.js';
import { useCount } from './hooks.js';

const { methods, comparisons } = days.conditions.normal;
const pair = (from, to) => comparisons.find((item) => item.from === from && item.to === to);
const change = pair('hospitals', 'both').meanResponse;
const surge = days.conditions.surge.methods;
const whole = Math.round;
const LONGEST = Math.max(...Object.keys(METHODS).map((key) => methods[key].meanResponse));

function Stat({ value, unit, children }) {
  const [element, shown] = useCount(whole(value));
  return <div data-reveal><dt><span ref={element} aria-hidden="true">{shown.toLocaleString('en-IN')}</span><span className="sr-only">{whole(value)}</span>{unit}</dt><dd>{children}</dd></div>;
}

/** The main result of the experiment with whole days. Every number comes from its saved file. */
export default function DayNumbers() {
  return (
    <>
      <dl className="stats">
        <Stat value={change.mean} unit=" s">faster on average than ambulances parked at hospitals, on a normal day (95% interval: {change.confidence95.map(whole).join(' to ')} s)</Stat>
        <Stat value={methods.both.withinTarget[0]} unit="%">of patients reached within 4 minutes, instead of {whole(methods.hospitals.withinTarget[0])}%</Stat>
        <Stat value={methods.both.calls} unit="">simulated patients on {days.days} days, the same ones for every method</Stat>
      </dl>

      <div className="proof">
        <div className="proof-bars" data-reveal>
          <h3>Average time until an ambulance arrives</h3>
          <ul className="days-bars">
            {Object.entries(METHODS).map(([key, name]) => (
              <li key={key}>
                <span>{name}</span>
                <span className="days-bar" aria-hidden="true"><i className={key === 'both' ? 'best' : ''} style={{ width: `${(100 * methods[key].meanResponse) / LONGEST}%` }} /></span>
                <strong>{whole(methods[key].meanResponse)} s</strong>
              </li>
            ))}
          </ul>
          <p className="small">Normal day, {days.assumptions.ambulances} ambulances. Shorter is better.</p>
        </div>
        <div className="proof-text" data-reveal>
          <h3>How it was measured</h3>
          <p>Every method got the same calls, traffic jams and signals. The planned spots were chosen with other places than the ones that were tested.</p>
          <h3>What it does not show</h3>
          <ul>
            <li>Calls, traffic and signal times are made up. This says nothing about real ambulances.</li>
            <li>In a sudden surge, planned spots do not replace missing ambulances: {surge.both.unserved} of {surge.both.calls.toLocaleString('en-IN')} patients still wait more than 30 minutes.</li>
            <li>Parking at hospitals is our own simple comparison, not a copy of a real service.</li>
          </ul>
          <p className="small">A newer planner that learns where calls come from was tested separately, on {planner.days} other days.</p>
          <a href="#/results">See all results</a>
        </div>
      </div>
    </>
  );
}
