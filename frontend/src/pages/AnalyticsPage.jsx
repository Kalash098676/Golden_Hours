import { useEffect, useState } from 'react';
import { getModel, getRaces, getSummary } from '../api/rest.js';
import BarChart from '../components/charts/BarChart.jsx';
import CostResult from '../components/CostResult.jsx';
import DayResult from '../components/DayResult.jsx';
import ExperimentResult from '../components/ExperimentResult.jsx';
import PlacementResult from '../components/PlacementResult.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { formatDuration, MODELS, RACE_SERIES, TYPES } from '../labels.js';
import days from '../data/days.json';
import planner from '../data/planner.json';
import { METHODS, PLANNERS } from '../dayStudy.js';

const RACES_SHOWN = 8;
const orDash = (seconds) => (seconds == null ? <span className="no-data">Nothing yet</span> : formatDuration(seconds));

export default function AnalyticsPage() {
  const [data, setData] = useState(null);
  const { error, attempt } = useAttempt();

  useEffect(() => {
    let active = true;
    attempt(async () => {
      const [summary, races, model] = await Promise.all([
        getSummary(), getRaces(RACES_SHOWN), getModel().catch(() => null), // the rest is useful without a model
      ]);
      if (active) setData({ ...summary, recent: races, model });
    });
    return () => { active = false; };
  }, [attempt]);

  if (!data) return <main className="page"><p className="muted" role="status">{error || 'Loading…'}</p></main>;
  const { trips, races, recent, model } = data;

  return (
    <main className="page">
      <h2>Analytics</h2>
      <p className="muted">All numbers come from simulated trips. They do not describe real ambulances or real time savings.</p>

      <dl className="tiles">
        <div><dt>Average response time</dt><dd>{orDash(trips.averageResponseSeconds)}</dd><dd className="muted">from the call to reaching the patient</dd></div>
        <div><dt>Average total trip</dt><dd>{orDash(trips.averageTotalSeconds)}</dd><dd className="muted">from the call to the hospital</dd></div>
        <div><dt>Average time saved</dt><dd>{orDash(races.averageSavedSeconds)}</dd><dd className="muted">per race, corridor against normal</dd></div>
        <div><dt>Completed</dt><dd>{trips.trips}</dd><dd className="muted">live trips, and {races.races} races</dd></div>
      </dl>

      <section>
        <h3>Experiment: 100 random races</h3>
        <p className="muted">Run once with fixed seeds and saved, so these numbers do not change when you use the simulator.</p>
        <ExperimentResult />
      </section>

      <section>
        <h3>Experiment: waiting spots against green lights</h3>
        <PlacementResult />
      </section>

      <section>
        <h3>Experiment: whole days with many patients</h3>
        <DayResult study={days} names={METHODS} best="both" />
      </section>

      <section>
        <h3>Experiment: planning with expected calls</h3>
        <DayResult study={planner} names={PLANNERS} best={planner.chosen} />
      </section>

      <section>
        <h3>Experiment: what green lights cost other drivers</h3>
        <CostResult />
      </section>

      <div className="page-columns">
        <section>
          <h3>Trips per hospital</h3>
          {trips.perHospital.length === 0 ? <p className="muted">Complete a trip on the live map to see it here.</p> : (
            <BarChart
              title="Completed trips per hospital"
              rowHeading="Hospital"
              series={[{ name: 'Trips', className: 'series-corridor' }]}
              rows={trips.perHospital.map(({ hospital, trips: count }) => ({ key: hospital, label: hospital, values: [count] }))}
              format={(value) => value.toLocaleString()}
            />
          )}
        </section>
        <section>
          <h3>Latest races, total trip time</h3>
          {recent.length === 0 ? <p className="muted">Run a race to compare trips with and without the corridor.</p> : (
            <BarChart
              title="Total trip time of the latest races"
              rowHeading="Race"
              series={RACE_SERIES}
              rows={recent.map((race) => ({
                key: race.id,
                label: `${TYPES[race.type]}, seed ${race.seed}`,
                values: [race.normal.totalSeconds, race.corridor.totalSeconds],
                note: `Saved ${formatDuration(race.savedSeconds)}`,
              }))}
              format={formatDuration}
            />
          )}
        </section>
      </div>

      <section>
        <h3>Traffic model</h3>
        {model ? (
          <>
            <div className="table-scroll">
              <table>
                <thead><tr><th scope="col">Model</th><th scope="col">MAE</th><th scope="col">RMSE</th></tr></thead>
                <tbody>
                  {model.results.map((result) => (
                    <tr key={result.model}>
                      <th scope="row">{MODELS[result.model] ?? result.model}{result.model === model.chosenModel && ' (in use)'}</th>
                      <td>{result.test.mae.toFixed(3)}</td><td>{result.test.rmse.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              Lower is better. Errors are in slowdown units, where 2.0 means twice as slow as an empty road. Tested on a
              later week of simulated data, so the scores say nothing about real traffic.
            </p>
          </>
        ) : <p className="muted">No predictions are loaded, so roads use their empty-road speed.</p>}
      </section>
    </main>
  );
}
