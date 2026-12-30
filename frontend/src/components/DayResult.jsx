import { useState } from 'react';
import study from '../data/days.json';
import { CONDITIONS, MEASURES, METHODS, showDifference } from '../dayStudy.js';

const { days, conditions, assumptions: { ambulances } } = study;

/** The saved experiment with whole days: choose a condition and a measure, and compare the methods. */
export default function DayResult() {
  const [condition, setCondition] = useState('normal');
  const [measureKey, setMeasure] = useState('meanResponse');
  const { methods, comparisons } = conditions[condition];
  const measure = MEASURES[measureKey];
  const values = Object.keys(METHODS).map((key) => ({ key, value: measure.of(methods[key]) }));
  const largest = Math.max(...values.map(({ value }) => value), 1);

  return (
    <div className="days">
      <div className="days-choices">
        <div className="segments" role="group" aria-label="Kind of day">
          {Object.entries(CONDITIONS).map(([key, { name }]) => (
            <button key={key} type="button" aria-pressed={key === condition} onClick={() => setCondition(key)}>{name}</button>
          ))}
        </div>
        <label>Show
          <select value={measureKey} onChange={(event) => setMeasure(event.target.value)}>
            {Object.entries(MEASURES).map(([key, { name }]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
      </div>
      <p className="muted">
        {CONDITIONS[condition].text(study.assumptions)} {ambulances} ambulances, {days} simulated days with about {Math.round(methods.current.calls / days)} calls each,
        {' '}{methods.current.calls.toLocaleString('en-IN')} patients in total.
      </p>

      <ul className="days-bars" aria-label={`${measure.name}, ${CONDITIONS[condition].name}`}>
        {values.map(({ key, value }) => (
          <li key={key}>
            <span>{METHODS[key]}</span>
            <span className="days-bar" aria-hidden="true"><i className={key === 'both' ? 'best' : ''} style={{ width: `${(100 * value) / largest}%` }} /></span>
            <strong>{measure.show(value)}</strong>
          </li>
        ))}
      </ul>
      <p className="muted">{measure.text}</p>

      <div className="table-scroll" tabIndex={0} role="region" aria-label="Comparison of the methods">
        <table>
          <thead>
            <tr>
              <th scope="col">Change</th><th scope="col">Average response</th><th scope="col">Slowest 10%</th>
              <th scope="col">Within 4 minutes</th>
            </tr>
          </thead>
          <tbody>
            {comparisons.map(({ from, to, ...item }) => (
              <tr key={`${from}-${to}`}>
                <th scope="row">{METHODS[from]} → {METHODS[to]}</th>
                {['meanResponse', 'p90Response', 'withinTarget'].map((name) => {
                  const { change, interval, verdict } = showDifference(item[name], name);
                  return <td key={name}><strong>{change}</strong><br /><span className="muted">{interval}<br />{verdict}</span></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Every method gets the same patients, traffic jams and missing ambulances. The range is the 95% interval, from one value per day. Below zero means worse.
        “Could be luck” means that a test over the {days} days, corrected for all {study.tests} comparisons, does not show a real difference.
      </p>
    </div>
  );
}
