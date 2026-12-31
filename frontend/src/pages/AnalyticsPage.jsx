import { useEffect, useState } from 'react';
import { getCoverage, getModel, getRaces, getShadowReport, getSummary } from '../api/rest.js';
import BarChart from '../components/charts/BarChart.jsx';
import CostResult from '../components/CostResult.jsx';
import DayResult from '../components/DayResult.jsx';
import ExperimentResult from '../components/ExperimentResult.jsx';
import EmptyState from '../components/EmptyState.jsx';
import PageHead from '../components/PageHead.jsx';
import PlacementResult from '../components/PlacementResult.jsx';
import ShadowReport from '../components/ShadowReport.jsx';
import Tabs from '../components/Tabs.jsx';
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
  const [shadow, setShadow] = useState(false);
  const { error, attempt } = useAttempt();

  useEffect(() => {
    let active = true;
    attempt(async () => {
      const { active: watching } = await getShadowReport(new Date(Date.now() - 86_400_000).toISOString()).catch(() => ({ active: false }));
      if (active) setShadow(watching);
      if (watching) return;
      const [summary, races, model, coverage] = await Promise.all([
        getSummary(), getRaces(RACES_SHOWN), getModel().catch(() => null), getCoverage().catch(() => null), // the rest is useful without them
      ]);
      if (active) setData({ ...summary, recent: races, model, coverage });
    });
    return () => { active = false; };
  }, [attempt]);

  // Everything else on this page is about simulated trips. Next to real ones it would only confuse.
  if (shadow) {
    return (
      <main className="page">
        <PageHead title="Shadow pilot">What people decided, next to what GoldenHour would have done. It sent nothing to anyone.</PageHead>
        <ShadowReport />
      </main>
    );
  }
  if (!data) return <main className="page"><p className="muted" role="status">{error || 'Loading…'}</p></main>;
  const { races, recent, model, coverage } = data;

  const trips = (
    <>
      <TripReport />
      <section>
        <h2>Coverage and moving <span className="data-kind">Now, and from the experiment</span></h2>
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
          <h2>Latest races, total trip time</h2>
          {recent.length === 0 ? <EmptyState icon="race" title="No races yet">Run a race to compare trips with and without the corridor.</EmptyState> : (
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
    </>
  );
  const experiments = (
    <>
      <section>
        <h2>Experiment: 100 random races</h2>
        <p className="muted">Run once with fixed seeds and saved, so these numbers do not change when you use the simulator.</p>
        <ExperimentResult />
      </section>
      <section>
        <h2>Experiment: waiting spots against green lights</h2>
        <PlacementResult />
      </section>
      <section>
        <h2>Experiment: whole days with many patients</h2>
        <DayResult study={days} names={METHODS} best="both" />
      </section>
      <section>
        <h2>Experiment: planning with expected calls</h2>
        <DayResult study={planner} names={PLANNERS} best={planner.chosen} />
      </section>
      <section>
        <h2>Experiment: what green lights cost other drivers</h2>
        <CostResult />
      </section>
    </>
  );
  const trafficModel = (
    <section>
      <h2>Traffic model</h2>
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
  );

  return (
    <main className="page">
      <PageHead title="Analytics">How fast patients were reached, and what the experiments showed. All numbers come from simulated trips. They do not describe real ambulances or real time savings.</PageHead>
      <Tabs
        label="Kind of numbers"
        tabs={[{ key: 'trips', label: 'Saved trips', content: trips }, { key: 'experiments', label: 'Experiments', content: experiments }, { key: 'model', label: 'Traffic model', content: trafficModel }]}
      />
    </main>
  );
}
