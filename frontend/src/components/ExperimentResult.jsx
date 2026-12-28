import experiment from '../data/experiment.json';
import ColumnChart from './charts/ColumnChart.jsx';

const { summary, bins } = experiment;

const columns = bins.map(({ label, count }) => {
  const changed = label !== 'None' && label !== 'Slower';
  const notes = { None: 'No time saved', Slower: 'The corridor was slower' };
  return { label, count, className: changed ? 'series-corridor' : 'series-normal', note: notes[label] ?? `Saved ${label} seconds` };
});

const FACTS = [
  ['Average saved', `${summary.meanSavedSeconds} s`, `${summary.meanSavedPercent}% of the trip`],
  ['Likely range of the average', `${summary.confidence95.map((value) => value.toFixed(1)).join(' to ')} s`, '95% confidence interval'],
  ['Middle race', `${summary.medianSavedSeconds} s`, 'median, half saved more and half less'],
  ['Most saved', `${summary.mostSavedSeconds} s`, 'in one race'],
];

/** The saved 100-race experiment. Used on the home page and in Analytics. */
export default function ExperimentResult() {
  return (
    <div className="experiment">
      <ColumnChart
        title={`Seconds saved by the green corridor in ${summary.races} simulated races`}
        axisTitle="Seconds saved"
        columnHeading="Seconds saved"
        valueHeading="Races"
        columns={columns}
      />
      <dl className="experiment-facts">
        {FACTS.map(([name, value, note]) => (
          <div key={name}><dt>{name}</dt><dd>{value}</dd><dd className="muted">{note}</dd></div>
        ))}
      </dl>
    </div>
  );
}
