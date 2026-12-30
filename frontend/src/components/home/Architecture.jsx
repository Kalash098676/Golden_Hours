import { TECHNOLOGY } from './content.js';
import Icon from '../Icon.jsx';

const PARTS = [
  ['Your browser', 'Map, dashboards and the driver page', 'React, Leaflet'],
  ['Server', 'Logins, permissions, live updates', 'Node.js, Express, WebSockets'],
  ['Simulation engine', 'Chooses ambulances, routes, signals and waiting spots', 'Dijkstra, A*, own planner'],
  ['Database', 'Users, ambulances, trips, activity log', 'MongoDB'],
];

/** How the parts work together, and what each technology is for. */
export default function Architecture() {
  return (
    <>
      <ol className="architecture" data-reveal>
        {PARTS.map(([name, job, tools]) => <li key={name}><h3>{name}</h3><p>{job}</p><span>{tools}</span></li>)}
      </ol>
      <p className="small centred">Prepared beforehand: roads from OpenStreetMap, and predictions of traffic and calls from a Random Forest. The public simulation runs the same engine inside your browser, without the server.</p>
      <ul className="technology">
        {TECHNOLOGY.map(([name, job, text, icon, tone], i) => (
          <li key={name} className={`tone-${tone}`} data-reveal style={{ '--turn': i % 4 }}>
            <span className="icon-tile"><Icon name={icon} /></span><h3>{name}</h3><strong>{job}</strong><p>{text}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
