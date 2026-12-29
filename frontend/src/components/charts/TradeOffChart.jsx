import { useState } from 'react';
import { useWidth } from '../../hooks/useWidth.js';
import { axisScale, axisTicks } from './axis.js';

const TOP = 16; // room for the labels above the highest points
const PLOT = 220;
const AXIS = 46;
const LEFT = 28;
const RIGHT = 18;

/**
 * Connected points: what is gained (up) against what it costs (right).
 * @param {{ key: string, name: string, className: string, points: { label: string, x: number, y: number }[] }[]} series
 */
export default function TradeOffChart({ title, series, pointHeading, xTitle, yTitle, formatX, formatY }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null); // { line, point }
  const all = series.flatMap(({ points }) => points);
  const ticksOf = (key) => axisTicks(Math.min(...all.map((point) => point[key])), Math.max(...all.map((point) => point[key])));
  const [xTicks, yTicks] = [ticksOf('x'), ticksOf('y')];
  const x = axisScale(xTicks, LEFT, Math.max(LEFT, width - RIGHT));
  const y = axisScale(yTicks, TOP + PLOT, TOP);
  const shown = active && { ...series[active.line].points[active.point], name: series[active.line].name };

  return (
    <figure className="chart">
      <figcaption className="chart-legend">
        {series.map(({ key, name, className }) => (
          <span key={key}><svg width="12" height="12" aria-hidden="true"><circle className={className} cx="6" cy="6" r="5" /></svg>{name}</span>
        ))}
      </figcaption>
      <p className="chart-axis-title">{yTitle}</p>
      <div ref={ref} className="chart-plot" onPointerLeave={() => setActive(null)}>
        <svg width={width} height={TOP + PLOT + AXIS} role="img" aria-label={`${title}. The same numbers are in the table below.`}>
          {yTicks.map((tick) => (
            <g key={tick}>
              <line className="chart-base" x1={LEFT} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="chart-value" textAnchor="end" x={LEFT - 6} y={y(tick) + 4}>{tick}</text>
            </g>
          ))}
          {xTicks.map((tick) => <text key={tick} className="chart-value" textAnchor="middle" x={x(tick)} y={TOP + PLOT + 18}>{tick}</text>)}
          <text className="chart-value" textAnchor="middle" x={width / 2} y={TOP + PLOT + 40}>{xTitle}</text>
          {series.map(({ key, className, points }, line) => (
            <g key={key} className={className}>
              <polyline className="chart-line" points={points.map((point) => `${x(point.x)},${y(point.y)}`).join(' ')} />
              {points.map((point, i) => (
                <g key={point.label} onPointerEnter={() => setActive({ line, point: i })}>
                  <circle className="chart-target" cx={x(point.x)} cy={y(point.y)} r="16" />
                  <circle className="chart-point" cx={x(point.x)} cy={y(point.y)} r={active?.line === line && active.point === i ? 7 : 5} />
                  <text className="chart-value" textAnchor="middle" x={x(point.x)} y={y(point.y) + (i === 0 ? 20 : -10)}>{point.label}</text>
                </g>
              ))}
            </g>
          ))}
        </svg>
        {shown && (
          <div className="chart-tooltip" style={{ top: TOP + PLOT / 2 - 20 }}>
            <strong>{pointHeading}: {shown.label}</strong>
            <span>{shown.name}</span>
            <span>{yTitle}: {formatY(shown.y)}</span>
            <span>Others wait: {formatX(shown.x)}</span>
          </div>
        )}
      </div>
    </figure>
  );
}
