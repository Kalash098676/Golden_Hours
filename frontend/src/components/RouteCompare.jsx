import { formatDuration } from '../labels.js';

const ROWS = [
  ['Nodes visited', ({ nodesVisited }) => nodesVisited.toLocaleString()],
  ['Runtime', ({ runtimeMs }) => `${runtimeMs.toFixed(2)} ms`],
  ['Travel time', ({ seconds }) => formatDuration(seconds)],
  ['Distance', ({ meters }) => `${(meters / 1000).toFixed(2)} km`],
];

/** points is null when the tool is off. */
export default function RouteCompare({ points, result, disabled, onStart, onStop }) {
  const hint = ['Click the map to choose the start.', 'Now click the end.'][points?.length] ?? '';
  return (
    <section>
      <h2>Dijkstra and A*</h2>
      <div className="buttons">
        <button type="button" onClick={onStart} disabled={disabled}>{points ? 'Start again' : 'Compare a route'}</button>
        {points && <button type="button" onClick={onStop}>Close</button>}
      </div>
      <p className="muted hint" role="status">{hint}</p>
      {result && (
        <table>
          <thead>
            <tr><th scope="col"><span className="visually-hidden">Measure</span></th><th scope="col">Dijkstra</th><th scope="col">A*</th></tr>
          </thead>
          <tbody>
            {ROWS.map(([label, format]) => (
              <tr key={label}><th scope="row">{label}</th><td>{format(result.dijkstra)}</td><td>{format(result.astar)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
