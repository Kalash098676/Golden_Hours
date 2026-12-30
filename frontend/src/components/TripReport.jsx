import { useEffect, useState } from 'react';
import { getReport, getReportTrips } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { formatDuration, SEVERITIES, TYPES } from '../labels.js';
import { tripsCsv } from '../report/csv.js';
import {
  AREAS, describeFilters, download, duration, formatKey, keyTime, mainNumbers, percent, RANGES, reportPdf, reportQuery,
} from '../report/tripReport.js';
import BarChart from './charts/BarChart.jsx';
import TrendChart from './charts/TrendChart.jsx';
import EmptyState from './EmptyState.jsx';

const SERIES = [{ key: 'median', name: 'Median', className: 'series-corridor' }, { key: 'p90', name: 'Slowest 10%', className: 'series-slowest' }];
const START = { range: 'month', from: '', to: '', type: '', severity: '', area: '' };

/** Round steps of a clock, from zero to above the largest value. */
function timeTicks(largest) {
  const step = [15, 30, 60, 120, 300, 600, 1200, 1800, 3600].find((seconds) => largest / seconds <= 5) ?? Math.ceil(largest / 18_000) * 3600;
  return Array.from({ length: Math.max(1, Math.ceil(largest / step)) + 1 }, (_, i) => i * step);
}

function Choice({ label, value, options, all, onChange }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {all && <option value="">{all}</option>}
        {Object.entries(options).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select>
    </label>
  );
}

/** All saved trips in numbers, with filters and downloads. */
export default function TripReport() {
  const [filters, setFilters] = useState(START);
  const [result, setResult] = useState(null); // { report, query, filters }
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();
  const set = (key) => (value) => setFilters((old) => ({ ...old, [key]: value }));
  const complete = reportQuery(filters) !== null;

  useEffect(() => {
    const query = reportQuery(filters);
    if (!query) return undefined;
    let current = true; // ignore this answer if a newer request has started
    attempt(async () => {
      const report = await getReport(query);
      if (current) setResult({ report, query, filters });
    });
    return () => { current = false; };
  }, [filters, attempt]);

  const fresh = result?.filters === filters;
  const name = `goldenhour-report-${new Date().toISOString().slice(0, 10)}`;
  async function saveCsv() {
    setBusy(true);
    await attempt(async () => download(`${name}.csv`, tripsCsv(await getReportTrips(result.query)), 'text/csv;charset=utf-8'));
    setBusy(false);
  }

  return (
    <section aria-label="Saved trips">
      <h2>Saved trips <span className="data-kind">Live simulation, saved</span></h2>
      <div className="filters">
        <Choice label="Time" value={filters.range} options={RANGES} onChange={set('range')} />
        {filters.range === 'custom' && ['from', 'to'].map((key) => (
          <label key={key}>{key === 'from' ? 'From' : 'To'}<input type="date" value={filters[key]} onChange={(event) => set(key)(event.target.value)} /></label>
        ))}
        <Choice label="Type" value={filters.type} options={TYPES} all="All types" onChange={set('type')} />
        <Choice label="Severity" value={filters.severity} options={SEVERITIES} all="All severities" onChange={set('severity')} />
        <Choice label="Area" value={filters.area} options={AREAS} all="All areas" onChange={set('area')} />
        <div className="buttons">
          <button type="button" disabled={!fresh || busy || result.report.calls === 0} onClick={saveCsv}>Download CSV</button>
          <button type="button" disabled={!fresh || result.report.calls === 0} onClick={() => download(`${name}.pdf`, reportPdf(result.report, filters), 'application/pdf')}>Download PDF</button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!complete && <p className="muted" role="status">Choose the first and the last day.</p>}
      {!result && !error && <p className="muted" role="status">Loading…</p>}
      {result && complete && <Numbers report={result.report} filters={result.filters} waiting={!fresh} />}
    </section>
  );
}

function Numbers({ report, filters, waiting }) {
  const { trend, hotspots, workload, perHospital, limited } = report;
  if (report.calls === 0) return <div role="status"><EmptyState icon="chart" title="No trips to show">No trips for: {describeFilters(filters)}. Add an emergency on the live map, or choose a longer time.</EmptyState></div>;
  const largest = Math.max(...trend.points.map(({ p90 }) => p90 ?? 0), 1);
  return (
    <div aria-busy={waiting} className={waiting ? 'waiting' : undefined}>
      <dl className="tiles">
        {mainNumbers(report).map(([title, value, note]) => (
          <div key={title}><dt>{title}</dt><dd>{value === 'Nothing yet' ? <span className="no-data">{value}</span> : value}</dd><dd className="muted">{note}</dd></div>
        ))}
      </dl>
      {limited && <p className="muted">Only the newest {limited.toLocaleString('en')} trips are counted.</p>}

      <h3>Response time by {trend.by}</h3>
      {!trend.points.some(({ median }) => median != null) ? <EmptyState icon="chart" title="No finished response yet">The chart starts when an ambulance has reached a patient.</EmptyState> : (
        <TrendChart
          title={`Response time by ${trend.by}`} series={SERIES} rowHeading={trend.by === 'hour' ? 'Hour' : 'Day'}
          ticks={timeTicks(largest)} format={formatDuration}
          points={trend.points.map(({ key, calls, median, p90 }) => ({
            time: keyTime(key), label: formatKey(key, trend.by), values: { median, p90 }, note: `${calls} ${calls === 1 ? 'call' : 'calls'}`,
          }))}
        />
      )}

      <div className="page-columns">
        <div>
          <h3>Places with the most calls</h3>
          {hotspots.length === 0 ? <p className="muted">No two calls were close together.</p> : (
            <table>
              <thead><tr><th scope="col">Near</th><th scope="col">Calls</th><th scope="col">Average response</th></tr></thead>
              <tbody>{hotspots.map(({ road, position, calls, response }) => <tr key={position.join()}><th scope="row">{road}</th><td>{calls}</td><td>{duration(response.average)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
        <div>
          <h3>How busy each ambulance was</h3>
          <table>
            <thead><tr><th scope="col">Ambulance</th><th scope="col">Completed trips</th><th scope="col">Busy</th></tr></thead>
            <tbody>{workload.perAmbulance.map(({ id, code, trips, share }) => <tr key={id}><th scope="row">{code}</th><td>{trips}</td><td>{percent(share)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>

      {perHospital.length > 0 && (
        <>
          <h3>Completed trips per hospital</h3>
          <BarChart
            title="Completed trips per hospital" rowHeading="Hospital" series={[{ name: 'Trips', className: 'series-corridor' }]}
            rows={perHospital.map(({ hospital, trips }) => ({ key: hospital, label: hospital, values: [trips] }))} format={(value) => value.toLocaleString('en')}
          />
        </>
      )}
      <p className="muted">
        Times are simulated. Patients whom a driver found are not in the response times, because they waited for no ambulance. The busy
        share compares completed trips with the time between the first and the last call of every run of the server.
      </p>
    </div>
  );
}
