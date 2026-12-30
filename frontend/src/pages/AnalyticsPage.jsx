import { useEffect, useState } from 'react';
import { getCoverage, getModel, getRaces, getSummary } from '../api/rest.js';
import BarChart from '../components/charts/BarChart.jsx';
import CostResult from '../components/CostResult.jsx';
import DayResult from '../components/DayResult.jsx';
import ExperimentResult from '../components/ExperimentResult.jsx';
import PlacementResult from '../components/PlacementResult.jsx';
import TripReport from '../components/TripReport.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { formatDuration, MODELS, RACE_SERIES, TYPES } from '../labels.js';
import days from '../data/days.json';
import planner from '../data/planner.json';
import { METHODS, PLANNERS } from '../dayStudy.js';

const RACES_SHOWN = 8;
const { hospitals: atHospitals, [planner.chosen]: planned } = planner.conditions.normal.methods;
const percent = (share) => `${Math.round(100 * share)}%`;
const orDash = (seconds) => (seconds == null ? <span className="no-data">Nothing yet</span> : formatDuration(seconds));

export default function AnalyticsPage() {
  const [data, setData] = useState(null);
  const { error, attempt } = useAttempt();

  useEffect(() => {
    let active = true;
    attempt(async () => {
      const [summary, races, model, coverage] = await Promise.all([
        getSummary(), getRaces(RACES_SHOWN), getModel().catch(() => null), getCoverage().catch(() => null), // the rest is useful without them
      ]);
      if (active) setData({ ...summary, recent: races, model, coverage });
    });
    return () => { active = false; };
  }, [attempt]);

  if (!data) return <main className="page"><p className="muted" role="status">{error || 'Loading…'}</p></main>;
  const { races, recent, model, coverage } = data;

  return (
    <main className="page">
      <h2>Analytics</h2>
      <p className="muted">All numbers come from simulated trips. They do not describe real ambulances or real time savings.</p>

      <TripReport />

      <section>
        <h3>Coverage and moving <span className="data-kind">Now, and from the experiment</span></h3>
        <dl className="tiles">
          <div>
            <dt>Roads reached in 4 minutes</dt>
            <dd>{coverage?.now ? percent(coverage.now.shares[1]) : <span className="no-data">No free ambulance</span>}</dd>
            <dd className="muted">{coverage?.now ? `now, by ${coverage.free} free ambulances. Planned spots: ${percent(coverage.planned.shares[1])}` : 'now'}</dd>
          </div>
          <div>
            <dt>Saved by planned spots</dt><dd>{formatDuration(atHospitals.meanResponse - planned.meanResponse)}</dd>
            <dd className="muted">per call in the experiment, against waiting at hospitals</dd>
          </div>
          <div>
            <dt>Extra driving for that</dt><dd>{Math.round(planned.movingMinutesPerAmbulance - atHospitals.movingMinutesPerAmbulance)} min</dd>
            <dd className="muted">per ambulance and day, without a patient</dd>
          </div>
          <div><dt>Saved by green lights</dt><dd>{orDash(races.averageSavedSeconds)}</dd><dd className="muted">per race, average of {races.races} saved races</dd></div>
        </dl>
      </section>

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
