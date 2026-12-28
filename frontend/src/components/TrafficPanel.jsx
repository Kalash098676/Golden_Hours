import { formatDuration } from '../labels.js';

const pad = (value) => String(value).padStart(2, '0');

export default function TrafficPanel({
  sim, canAdmin, congestion, disabled, showTraffic, choosing, onShowTraffic, onChangeClock, onChoose, onRemove,
}) {
  const seconds = sim?.clockSeconds ?? 0;
  const hour = Math.floor(seconds / 3600);

  return (
    <section>
      <h2>Traffic</h2>
      <p className="city-clock">
        City time <strong>{pad(hour)}:{pad(Math.floor(seconds / 60) % 60)}</strong>, {sim?.dayType ?? 'weekday'}
      </p>
      <label className="toggle">
        <input type="checkbox" checked={showTraffic} disabled={disabled} onChange={(event) => onShowTraffic(event.target.checked)} />
        Show predicted traffic
      </label>
      {showTraffic && (
        <ul className="legend">
          <li><span style={{ height: 1.5, opacity: 0.45 }} />25% slower or more</li>
          <li><span style={{ height: 3, opacity: 0.65 }} />60% slower or more</li>
          <li><span style={{ height: 5, opacity: 0.9 }} />More than twice as slow</li>
        </ul>
      )}
      {canAdmin && <div className="fields">
        <label>
          Change hour
          <select value={hour} disabled={disabled} onChange={(event) => onChangeClock({ hour: Number(event.target.value) })}>
            {Array.from({ length: 24 }, (_, i) => <option key={i} value={i}>{pad(i)}:00</option>)}
          </select>
        </label>
        <label>
          Day type
          <select value={sim?.dayType ?? 'weekday'} disabled={disabled} onChange={(event) => onChangeClock({ dayType: event.target.value })}>
            <option value="weekday">Weekday</option>
            <option value="weekend">Weekend</option>
          </select>
        </label>
      </div>}

      <h3>Added congestion</h3>
      {congestion.length === 0 && <p className="muted">None</p>}
      <ul className="cards">
        {congestion.map(({ id, multiplier, roadCount, endsAt }) => (
          <li key={id}>
            <span className="card-title">
              <strong>{multiplier}x slower</strong>
              {canAdmin && <button type="button" disabled={disabled} onClick={() => onRemove(id)}>Remove</button>}
            </span>
            <span className="muted">
              {roadCount} road directions, ends in {formatDuration(Math.max(0, endsAt - (sim?.simTime ?? 0)))}
            </span>
          </li>
        ))}
      </ul>
      {canAdmin && <div className="buttons spaced">
        <button type="button" disabled={disabled} aria-pressed={choosing} onClick={onChoose}>
          {choosing ? 'Click the map, or press to cancel' : 'Add congestion'}
        </button>
      </div>}
    </section>
  );
}
