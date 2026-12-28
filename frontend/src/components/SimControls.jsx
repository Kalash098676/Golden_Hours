const SPEEDS = [1, 5, 10];

export function formatSimTime(seconds) {
  const whole = Math.floor(seconds);
  const parts = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60];
  return parts.map((part) => String(part).padStart(2, '0')).join(':');
}

export default function SimControls({ sim, canAdmin, disabled, onChange }) {
  return (
    <section>
      <h2>Simulated time</h2>
      <p className="clock">{sim ? formatSimTime(sim.simTime) : '--:--:--'}</p>
      {!canAdmin && sim && <p className="muted">{sim.paused ? 'Paused' : `Running at ${sim.speed}x`}</p>}
      {canAdmin && <div className="buttons">
        <button type="button" disabled={disabled || !sim} onClick={() => onChange({ paused: !sim.paused })}>
          {sim?.paused ? 'Resume' : 'Pause'}
        </button>
        <div className="buttons" role="group" aria-label="Simulation speed">
          {SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              disabled={disabled || !sim}
              aria-pressed={sim?.speed === speed}
              onClick={() => onChange({ speed })}
            >
              {speed}x
            </button>
          ))}
        </div>
      </div>}
    </section>
  );
}
