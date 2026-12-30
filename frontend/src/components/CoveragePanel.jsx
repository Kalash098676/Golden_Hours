const percent = (share) => `${Math.round(share * 100)}%`;

/** How fast the free ambulances could reach a new patient, before and after planning. */
export default function CoveragePanel({ data, view, disabled, onView, autoMove = false, onAutoMove }) {
  const none = data?.free === 0;
  const off = disabled || !data || none;
  const planned = view === 'planned';
  return (
    <section>
      <h2>Coverage</h2>
      <p className="muted">How long a free ambulance needs to reach each road. Red lights are not included.</p>
      <button type="button" className="primary spaced coverage-button" disabled={off} onClick={() => onView(planned ? 'now' : 'planned')}>
        {planned ? 'Show current spots' : 'Show planned spots'}
      </button>
      <label className="toggle">
        <input type="checkbox" checked={view !== 'off'} disabled={off} onChange={(event) => onView(event.target.checked ? 'now' : 'off')} />
        Colour the roads
      </label>
      {onAutoMove && (
        <label className="toggle">
          <input type="checkbox" checked={autoMove} disabled={disabled} onChange={(event) => onAutoMove(event.target.checked)} />
          Move ambulances to planned spots by themselves
        </label>
      )}
      {none && <p className="muted">All ambulances are busy.</p>}
      {view !== 'off' && !none && (
        <ul className="legend coverage-legend">
          <li><span />Under 2 minutes</li>
          <li><span />2 to 4 minutes</li>
          <li><span />Over 4 minutes</li>
        </ul>
      )}
      {data?.now && (
        <table className="coverage-table">
          <thead><tr><th scope="col">{data.free} free ambulance{data.free === 1 ? '' : 's'}</th><th scope="col">Now{view === 'now' && ' (on the map)'}</th><th scope="col">Planned{planned && ' (on the map)'}</th></tr></thead>
          <tbody>
            <tr><th scope="row">Average drive</th><td>{data.now.averageSeconds} s</td><td>{data.planned.averageSeconds} s</td></tr>
            <tr><th scope="row">Under 2 minutes</th><td>{percent(data.now.shares[0])}</td><td>{percent(data.planned.shares[0])}</td></tr>
            <tr><th scope="row">Under 4 minutes</th><td>{percent(data.now.shares[1])}</td><td>{percent(data.planned.shares[1])}</td></tr>
          </tbody>
        </table>
      )}
      <p className="muted">
        Planned spots (P) follow the traffic now and the places where calls are expected at this time of day. Those places were
        learned from made-up calls, because we have no real call data. Ambulances with a real driver never move by themselves.
      </p>
    </section>
  );
}
