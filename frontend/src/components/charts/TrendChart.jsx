import { useState } from 'react';
import { useWidth } from '../../hooks/useWidth.js';

const TOP = 14;
const PLOT = 200;
const AXIS = 30;
const LEFT = 44;
const RIGHT = 16;
const LABEL_WIDTH = 104; // the first label starts at the axis, so it needs more room to the next one

/**
 * Lines over time, starting at zero. A point without a value leaves the line out there.
 * @param {{ key: string, name: string, className: string }[]} series
 * @param {{ time: number, label: string, note: string, values: object }[]} points  in order of time
 */
export default function TrendChart({ title, series, points, ticks, format, rowHeading }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const [first, last] = [points[0].time, points.at(-1).time];
  const right = Math.max(LEFT + 1, width - RIGHT);
  const x = (time) => (first === last ? (LEFT + right) / 2 : LEFT + ((time - first) / (last - first)) * (right - LEFT));
  const y = (value) => TOP + PLOT - (value / ticks.at(-1)) * PLOT;
  const every = Math.ceil(points.length / Math.max(1, Math.floor((right - LEFT) / LABEL_WIDTH)));
  const shown = points[active];

  function nearest({ clientX, currentTarget }) {
    const at = clientX - currentTarget.getBoundingClientRect().left;
    const distances = points.map(({ time }) => Math.abs(x(time) - at));
    setActive(distances.indexOf(Math.min(...distances)));
  }

  return (
    <figure className="chart">
      <figcaption className="chart-legend">
        {series.map(({ key, name, className }) => (
          <span key={key}><svg width="16" height="12" aria-hidden="true" className={className}><line className="chart-line" x2="16" y1="6" y2="6" /></svg>{name}</span>
        ))}
      </figcaption>
      <div ref={ref} className="chart-plot" onPointerMove={nearest} onPointerDown={nearest} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={TOP + PLOT + AXIS} role="img" aria-label={`${title}. The same numbers are in the table below.`}>
          <rect className="chart-target" width={width} height={TOP + PLOT + AXIS} />
          {ticks.map((tick) => (
            <g key={tick}>
              <line className="chart-base" x1={LEFT} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="chart-value" textAnchor="end" x={LEFT - 8} y={y(tick) + 4}>{format(tick)}</text>
            </g>
          ))}
          {points.map(({ time, label }, i) => i % every === 0 && (
            <text key={label} className="chart-value" textAnchor={i === 0 && points.length > 1 ? 'start' : 'middle'} x={i === 0 && points.length > 1 ? LEFT : Math.min(x(time), right - 30)} y={TOP + PLOT + 20}>{label}</text>
          ))}
          {shown && <line className="chart-cross" x1={x(shown.time)} x2={x(shown.time)} y1={TOP} y2={TOP + PLOT} />}
          {series.map(({ key, className }) => {
            const known = points.filter(({ values }) => values[key] !== null);
            return (
              <g key={key} className={className}>
                <polyline className="chart-line" points={known.map(({ time, values }) => `${x(time)},${y(values[key])}`).join(' ')} />
                {(known.length <= 31 ? known : known.filter((point) => point === shown)).map((point) => (
                  <circle key={point.label} className="chart-point" cx={x(point.time)} cy={y(point.values[key])} r={point === shown ? 6 : 4} />
                ))}
              </g>
            );
          })}
        </svg>
        {shown && (
          <div className="chart-tooltip" style={{ top: 0, ...(x(shown.time) > width / 2 && { right: 'auto', left: LEFT + 8 }) }}>
            <strong>{shown.label}</strong>
            {series.map(({ key, name }) => <span key={key}>{name}: {shown.values[key] === null ? 'nothing' : format(shown.values[key])}</span>)}
            <span className="muted">{shown.note}</span>
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">{rowHeading}</th>{series.map(({ key, name }) => <th key={key} scope="col">{name}</th>)}<th scope="col">Calls</th></tr></thead>
          <tbody>
            {points.map(({ label, values, note }) => (
              <tr key={label}><th scope="row">{label}</th>{series.map(({ key }) => <td key={key}>{values[key] === null ? '' : format(values[key])}</td>)}<td>{note.split(' ')[0]}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
