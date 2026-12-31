import { formatSimTime } from '../labels.js';

const SPEEDS = [1, 5, 10];

/** Always visible: the city's time and how fast it runs. */
export default function SimControls({ sim, canAdmin, disabled, onChange }) {
  const off = disabled || !sim;
  return (
    <section className="sim-bar">
      <div>
        <h2>City time</h2>
        <p className="clock">{sim ? formatSimTime(sim.clockSeconds) : '--:--:--'}</p>
        <p className="muted">
          {sim && `${sim.dayType === 'weekend' ? 'Weekend' : 'Weekday'}, ${sim.realOnly ? 'real time in India' : sim.paused ? 'paused' : `${sim.speed}x speed`}`}
        </p>
        {sim && <p className="muted">{sim.shadow ? 'All driving times are estimates from made-up traffic.' : sim.realOnly ? 'Only real ambulances with a driver on duty get calls. All driving times are estimates from made-up traffic.' : 'Simulation: simulated ambulances get calls too.'}</p>}
      </div>
      {canAdmin && !sim?.realOnly && (
        <div className="sim-buttons">
          <button type="button" disabled={off} onClick={() => onChange({ paused: !sim.paused })}>
            {sim?.paused ? 'Resume' : 'Pause'}
          </button>
          <div className="segments" role="group" aria-label="Simulation speed">
            {SPEEDS.map((speed) => (
              <button key={speed} type="button" disabled={off} aria-pressed={sim?.speed === speed} onClick={() => onChange({ speed })}>
                {speed}x
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
