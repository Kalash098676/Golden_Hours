import { useState } from 'react';
import { useWidth } from '../../hooks/useWidth.js';

const LABEL_HEIGHT = 20;
const BAR_HEIGHT = 14;
const BAR_GAP = 2;
const ROW_GAP = 14;
const VALUE_WIDTH = 56; // room for the number after the longest bar

/** A bar that is square at the start and rounded at the end of the data. */
function barPath(y, width) {
  const r = Math.min(4, width);
  return `M0,${y} h${width - r} a${r},${r} 0 0 1 ${r},${r} v${BAR_HEIGHT - 2 * r} a${r},${r} 0 0 1 ${-r},${r} h${r - width} z`;
}

/**
 * Horizontal bars drawn with plain SVG, starting at zero.
 * @param {{name: string, className: string}[]} series  one or two groups of bars
 * @param {{key: string, label: string, values: number[], note?: string}[]} rows
 */
export default function BarChart({ title, series, rows, format, rowHeading }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const largest = Math.max(...rows.flatMap(({ values }) => values), 1);
  const rowHeight = LABEL_HEIGHT + series.length * (BAR_HEIGHT + BAR_GAP) + ROW_GAP;
  const scale = (value) => (value / largest) * Math.max(0, width - VALUE_WIDTH);
  const shown = rows[active];

  return (
    <figure className="chart">
      {series.length > 1 && (
        <figcaption className="chart-legend">
          {series.map(({ name, className }) => (
            <span key={name}><svg width="12" height="12" aria-hidden="true"><rect className={className} width="12" height="12" rx="2" /></svg>{name}</span>
          ))}
        </figcaption>
      )}
      <div ref={ref} className="chart-plot" onPointerLeave={() => setActive(null)}>
        <svg width={width} height={rows.length * rowHeight} role="img" aria-label={`${title}. The same numbers are in the table below.`}>
          {rows.map(({ key, label, values }, i) => (
            <g key={key} transform={`translate(0,${i * rowHeight})`} onPointerEnter={() => setActive(i)}>
              <rect className={active === i ? 'chart-hover' : 'chart-target'} y={-ROW_GAP / 2} width={width} height={rowHeight} />
              <text className="chart-label" y="13">{label}</text>
              {values.map((value, s) => {
                const y = LABEL_HEIGHT + s * (BAR_HEIGHT + BAR_GAP);
                return (
                  <g key={series[s].name}>
                    <path className={series[s].className} d={barPath(y, scale(value))} />
                    <text className="chart-value" x={scale(value) + 6} y={y + 11}>{format(value)}</text>
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {shown && (
          <div className="chart-tooltip" style={{ top: active * rowHeight + rowHeight - ROW_GAP }}>
            <strong>{shown.label}</strong>
            {shown.values.map((value, s) => <span key={series[s].name}>{series[s].name}: {format(value)}</span>)}
            {shown.note && <span className="muted">{shown.note}</span>}
          </div>
        )}
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">{rowHeading}</th>{series.map(({ name }) => <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ key, label, values }) => (
              <tr key={key}><th scope="row">{label}</th>{values.map((value, s) => <td key={series[s].name}>{format(value)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
