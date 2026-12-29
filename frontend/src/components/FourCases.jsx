import placement from '../data/placement.json';
import BarChart from './charts/BarChart.jsx';

const { cases, savedComparedWithCurrent: saved } = placement;
const NAMES = {
  current: 'Starting spots, normal signals',
  corridorOnly: 'Green lights only',
  placementOnly: 'Better waiting spots only',
  both: 'Both together',
};

/** The main result of the project, for the home page. */
export default function FourCases() {
  return (
    <BarChart
      title="Average trip from the call to the hospital, in seconds"
      rowHeading="Case"
      series={[{ name: 'Average trip', className: 'series-corridor' }]}
      rows={Object.entries(NAMES).map(([key, label]) => ({
        key,
        label: saved[key] ? `${label}: saves ${Math.round(saved[key].total.meanSaved)} s` : label,
        values: [cases[key].total.mean],
      }))}
      format={(value) => `${Math.round(value)} s`}
    />
  );
}
