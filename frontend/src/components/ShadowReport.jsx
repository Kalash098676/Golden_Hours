import { useEffect, useState } from 'react';
import { getShadowReport } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { DISAGREE_REASONS, LEFT_OUT, MISSED_REASONS, SEVERITIES } from '../labels.js';

const DAYS = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
const minutes = (seconds) => `${(Math.abs(seconds) / 60).toFixed(1)} min`;
const percent = (share) => `${Math.round(100 * share)}%`;
const None = () => <span className="no-data">Nothing yet</span>;
const trips = (count) => `${count} ${count === 1 ? 'trip' : 'trips'}`;

function Counts({ title, counts, names }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (rows.length === 0) return null;
  return (
    <div className="table-scroll">
      <table>
        <thead><tr><th scope="col">{title}</th><th scope="col">Number</th></tr></thead>
        <tbody>{rows.map(([key, count]) => <tr key={key}><th scope="row">{names[key] ?? key}</th><td>{count}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function Eta({ title, eta: { count, medianError, medianSize, p90Size, enough, left } }) {
  return (
    <>
      <h3>{title}</h3>
      <dl className="tiles">
        <div>
          <dt>Usual error</dt><dd>{medianSize === null ? <None /> : minutes(medianSize)}</dd>
          <dd className="muted">half of {trips(count)} were closer than this</dd>
        </div>
        <div>
          <dt>Error in 9 of 10 trips</dt><dd>{p90Size === null ? <span className="no-data">Too few trips</span> : minutes(p90Size)}</dd>
          <dd className="muted">at most, from {trips(count)}</dd>
        </div>
        <div>
          <dt>Direction</dt><dd>{medianError === null ? <None /> : medianError === 0 ? 'On time' : `${minutes(medianError)} ${medianError > 0 ? 'later' : 'earlier'}`}</dd>
          <dd className="muted">than estimated, in the middle of {trips(count)}</dd>
        </div>
      </dl>
      {!enough && <p className="notice">{trips(count)} measured. That is too few to judge the estimates.</p>}
      <Counts title="Left out, because" counts={left} names={LEFT_OUT} />
    </>
  );
}

function Agreement({ part, result: { count, same, share, enough, reasons, noReason, noSuggestion, outside } }) {
  return (
    <>
      <h3>{part === 'ambulance' ? 'Ambulance' : 'Hospital'}</h3>
      <dl className="tiles">
        <div><dt>Same choice</dt><dd>{share === null ? <None /> : percent(share)}</dd><dd className="muted">{same} of {count} decisions</dd></div>
        <div><dt>Not compared</dt><dd>{noSuggestion + (outside ?? 0)}</dd><dd className="muted">{noSuggestion} without a suggestion{outside !== undefined && `, ${outside} with a vehicle that is not in GoldenHour`}</dd></div>
      </dl>
      {!enough && <p className="notice">{count} decisions compared. That is too few to judge.</p>}
      <Counts title="Why people chose differently" counts={{ ...reasons, ...(noReason > 0 && { none: noReason }) }} names={{ ...DISAGREE_REASONS[part], none: 'No reason given' }} />
    </>
  );
}

/** The rule for leaving shadow mode asks for enough critical calls. */
function Urgencies({ rows }) {
  return (
    <section>
      <h2>By urgency</h2>
      <div className="table-scroll">
        <table>
          <thead><tr><th scope="col">Urgency</th><th scope="col">Calls</th><th scope="col">Usual error to the patient</th><th scope="col">Same ambulance</th></tr></thead>
          <tbody>
            {rows.map(({ severity, calls, trips: measured, medianSize, enoughTrips, compared, share, enoughCompared }) => (
              <tr key={severity}>
                <th scope="row">{SEVERITIES[severity]}</th><td>{calls}</td>
                <td>{medianSize === null ? <None /> : `${minutes(medianSize)} (${trips(measured)}${enoughTrips ? '' : ', too few'})`}</td>
                <td>{share === null ? <None /> : `${percent(share)} (of ${compared}${enoughCompared ? '' : ', too few'})`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">Below 30, a number says little. The urgency is the last one that was entered.</p>
    </section>
  );
}

export function ShadowNumbers({ report: { calls, eta, ambulance, hospital, bySeverity, gaps, missed, limited } }) {
  return (
    <>
      <section>
        <h2>Calls</h2>
        <dl className="tiles">
          <div><dt>Entered</dt><dd>{calls.entered}</dd><dd className="muted">{calls.decided} with a recorded ambulance, {calls.cancelled} cancelled before</dd></div>
          <div><dt>Without a decision</dt><dd>{calls.open}</dd><dd className="muted">of {calls.entered} entered calls</dd></div>
          <div><dt>Missed</dt><dd>{missed.count}</dd><dd className="muted">noted by hand. Compare with the register of the hospital, because forgotten calls are missing here</dd></div>
        </dl>
        {limited && <p className="notice">Only the newest {limited} calls are counted.</p>}
        <Counts title="Why calls were missed" counts={missed.reasons} names={MISSED_REASONS} />
      </section>
      <section>
        <h2>How wrong the estimates were</h2>
        <Eta title="Drive to the patient" eta={eta.toPatient} />
        <Eta title="Drive to the hospital" eta={eta.toHospital} />
        <p className="muted">Counted from the moment the decision was recorded. A tracker notices an arrival some 20 to 30 seconds late, so a little of the error is ours.</p>
      </section>
      <section>
        <h2>How often people decided the same</h2>
        <Agreement part="ambulance" result={ambulance} />
        <Agreement part="hospital" result={hospital} />
        <p className="muted">A different choice is not a mistake. People often know what GoldenHour does not.</p>
      </section>
      <Urgencies rows={bySeverity} />
      <section>
        <h2>Trips without a location</h2>
        <dl className="tiles">
          <div><dt>Trips with a gap</dt><dd>{gaps.withGap}</dd><dd className="muted">of {trips(gaps.trips)}</dd></div>
          <div><dt>Time without a location</dt><dd>{gaps.share === null ? <None /> : percent(gaps.share)}</dd><dd className="muted">of all driving and waiting time in {trips(gaps.trips)}</dd></div>
          <div><dt>Longest gap</dt><dd>{gaps.longestSeconds === null ? 'None' : minutes(gaps.longestSeconds)}</dd><dd className="muted">from {gaps.gaps} gaps. The first 30 seconds are not counted</dd></div>
        </dl>
      </section>
      <p className="notice">These numbers do not show how much time GoldenHour could save, because no ambulance followed its suggestions.</p>
    </>
  );
}

/** The report of the shadow pilot. */
export default function ShadowReport() {
  const [days, setDays] = useState(30);
  const [report, setReport] = useState(null);
  const { error, attempt } = useAttempt();
  useEffect(() => {
    let active = true;
    attempt(async () => {
      const answer = await getShadowReport(new Date(Date.now() - days * 86_400_000).toISOString());
      if (active) setReport(answer);
    });
    return () => { active = false; };
  }, [days, attempt]);
  return (
    <>
      <label className="threshold">Time
        <select value={days} onChange={({ target }) => setDays(Number(target.value))}>{Object.entries(DAYS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      {report ? <ShadowNumbers report={report} /> : !error && <p className="muted" role="status">Loading…</p>}
    </>
  );
}
