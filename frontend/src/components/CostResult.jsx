import cost from '../data/cost.json';
import TradeOffChart from './charts/TradeOffChart.jsx';

const { driving, withSpots, patients, assumptions } = cost;
const { waits, careful } = driving;
const best = waits.recommendedLead;
const seconds = (value) => `${value.toFixed(1)} s`;
const vehicleSeconds = (value) => `${value.toFixed(1)} vehicle-seconds`;
const range = ({ confidence95 }) => confidence95.map((value) => value.toFixed(1)).join(' to ');
const at = ({ leads }, lead) => leads.find(({ leadSeconds }) => leadSeconds === lead);

const LINES = [
  ['waits', 'Compared with waiting at red', 'series-corridor'],
  ['careful', 'Compared with passing red carefully', 'series-careful'],
].map(([key, name, className]) => ({
  key, name, className,
  points: driving[key].leads.map(({ leadSeconds, saved, extraDelay }) => ({ label: `${leadSeconds} s`, x: extraDelay.mean, y: saved.mean })),
}));

/** The saved cost experiment: what the corridor takes from other drivers. */
export default function CostResult() {
  return (
    <>
      <p>
        <strong>Recommended lead time: {best} seconds.</strong> It is the shortest one that keeps at least{' '}
        {assumptions.enoughShare * 100}% of the largest saving. At 30 seconds the ambulance saves{' '}
        {seconds(at(waits, 30).saved.mean)} instead of {seconds(at(waits, best).saved.mean)}, but all other drivers together
        wait {at(waits, 30).extraDelay.mean.toFixed(0)} vehicle-seconds longer instead of {at(waits, best).extraDelay.mean.toFixed(0)}.
      </p>
      <p className="muted">
        The lead time is how early a light may turn green for the ambulance. Averages of {patients} simulated trips. The
        queues use assumed traffic, not counted vehicles.
      </p>
      <TradeOffChart
        title="Ambulance time saved against waiting of other drivers, for each lead time"
        series={LINES}
        pointHeading="Lead time"
        yTitle="Seconds saved per trip"
        xTitle="Extra waiting of all others, vehicle-seconds"
        formatX={vehicleSeconds}
        formatY={seconds}
      />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Lead time</th><th scope="col">Saved</th><th scope="col">95% interval</th>
              <th scope="col">Others wait longer</th><th scope="col">95% interval</th><th scope="col">Saved against careful driving</th>
            </tr>
          </thead>
          <tbody>
            {waits.leads.map(({ leadSeconds, saved, extraDelay }) => (
              <tr key={leadSeconds}>
                <th scope="row">{leadSeconds} s{leadSeconds === best && ' (recommended)'}</th>
                <td>{seconds(saved.mean)}</td><td>{range(saved)}</td>
                <td>{extraDelay.mean.toFixed(1)}</td><td>{range(extraDelay)}</td>
                <td>{seconds(at(careful, leadSeconds).saved.mean)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Ambulances that slow down and pass red lights carefully lose much less time, so against them the corridor saves only{' '}
        {seconds(at(careful, best).saved.mean)}. They pass {careful.normal.redsPassed} red lights per trip, and with the
        corridor {at(careful, best).redsPassed}. Planned waiting spots alone save {seconds(withSpots.waits.placementOnly.saved.mean)}{' '}
        with queues, or {seconds(withSpots.careful.placementOnly.saved.mean)} when ambulances drive carefully.
      </p>
    </>
  );
}
