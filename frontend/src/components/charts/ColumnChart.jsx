import { useState } from 'react';
import { useWidth } from '../../hooks/useWidth.js';

const TOP = 22; // room for the number above the tallest column
const PLOT = 180;
const AXIS = 44;
const MAX_COLUMN = 44;

/** A column that is square at the bottom and rounded at the end of the data. */
function columnPath(x, width, height) {
  const r = Math.min(4, height, width / 2);
  return `M${x},${TOP + PLOT} v${r - height} a${r},${r} 0 0 1 ${r},${-r} h${width - 2 * r} a${r},${r} 0 0 1 ${r},${r} v${height - r} z`;
}

/**
 * Columns drawn with plain SVG, starting at zero.
 * @param {{ label: string, count: number, className: string, note: string }[]} columns
 */
export default function ColumnChart({ title, axisTitle, columnHeading, valueHeading, columns }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const largest = Math.max(...columns.map(({ count }) => count), 1);
  const step = width / columns.length;
  const columnWidth = Math.max(0, Math.min(MAX_COLUMN, step - 6));
  const shown = columns[active];
  const crowded = step < 52; // then only every second label fits

  return (
    <figure className="chart">
      <div ref={ref} className="chart-plot" onPointerLeave={() => setActive(null)}>
        <svg width={width} height={TOP + PLOT + AXIS} role="img" aria-label={`${title}. The same numbers are in the table below.`}>
          {columns.map(({ label, count, className }, i) => {
            const height = (count / largest) * PLOT;
            const middle = (i + 0.5) * step;
            return (
              <g key={label} onPointerEnter={() => setActive(i)}>
                <rect className={active === i ? 'chart-hover' : 'chart-target'} x={i * step} width={step} height={TOP + PLOT} />
                {count > 0 && <path className={className} d={columnPath(middle - columnWidth / 2, columnWidth, height)} />}
                <text className="chart-label" textAnchor="middle" x={middle} y={TOP + PLOT - height - 7}>{count}</text>
                {(!crowded || i % 2 === 0) && <text className="chart-value" textAnchor="middle" x={middle} y={TOP + PLOT + 18}>{label}</text>}
              </g>
            );
          })}
          <line className="chart-base" x2={width} y1={TOP + PLOT} y2={TOP + PLOT} />
          <text className="chart-value" textAnchor="middle" x={width / 2} y={TOP + PLOT + 38}>{axisTitle}</text>
        </svg>
        {shown && <div className="chart-tooltip"><strong>{shown.count} {shown.count === 1 ? 'race' : 'races'}</strong><span>{shown.note}</span></div>}
      </div>
      <details>
        <summary>Show as a table</summary>
        <table>
          <thead><tr><th scope="col">{columnHeading}</th><th scope="col">{valueHeading}</th></tr></thead>
          <tbody>{columns.map(({ label, count }) => <tr key={label}><th scope="row">{label}</th><td>{count}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
