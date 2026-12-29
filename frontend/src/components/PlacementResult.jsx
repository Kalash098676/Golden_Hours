import placement from '../data/placement.json';
import BarChart from './charts/BarChart.jsx';

const { cases, savedComparedWithCurrent: saved, savedComparedWithRandom, testPatients, planningPatients, randomLayouts } = placement;
const NAMES = {
  current: 'Current spots, normal signals',
  corridorOnly: 'Green corridor only',
  placementOnly: 'Planned spots only',
  both: 'Both together',
  random: `${randomLayouts} random layouts, average`,
  hospitals: 'Parked at the hospitals',
};
const format = (value) => `${value.toFixed(1)} s`;

/** The saved four-way experiment, with its two extra baselines. */
export default function PlacementResult() {
  return (
    <>
      <p className="muted">
        Average trip from the call to the hospital. The spots were chosen with {planningPatients} patients and tested on{' '}
        {testPatients} others. Every place is equally likely to need help, which is an assumption.
      </p>
      <BarChart
        title="Average trip time in each case"
        rowHeading="Case"
        series={[{ name: 'Average trip', className: 'series-corridor' }]}
        rows={Object.entries(NAMES).map(([key, label]) => ({ key, label, values: [cases[key].total.mean] }))}
        format={format}
      />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Compared with the current spots</th><th scope="col">Average saved</th><th scope="col">95% interval</th>
              <th scope="col">Slowest 10% start at</th><th scope="col">Trips that got slower</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(saved).map(([key, { total }]) => (
              <tr key={key}>
                <th scope="row">{NAMES[key]}</th><td>{format(total.meanSaved)}</td>
                <td>{total.confidence95.map((value) => value.toFixed(1)).join(' to ')} s</td>
                <td>{format(cases[key].total.p90)}</td><td>{total.slower} of {testPatients}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        The current spots were picked at random and are worse than average. Compared with the average random layout, planned
        spots alone save {format(savedComparedWithRandom.placementOnly.total.meanSaved)}.
      </p>
    </>
  );
}
