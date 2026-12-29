import { useEffect, useRef, useState } from 'react';
import { roads } from '../../data/replay.json';
import scenarios from '../../data/scenarios.json';
import { badge, COLOURS, drawRoads, line, ring, vehicle } from '../../map/drawCity.js';
import { projector } from '../../map/replay.js';
import { formatDuration } from '../../labels.js';
import { useCanvas, wantsLessMotion } from './hooks.js';

const { spots, cases, patient } = scenarios;
const MOVE_MS = 1100;
const LAYOUTS = {
  current: { name: 'Random spots', trip: cases.current, colour: COLOURS.red },
  planned: { name: 'Planned spots', trip: cases.placementOnly, colour: COLOURS.blue },
};
const ALL = [...spots.current, ...spots.planned, patient.position];

/** Six ambulances that glide between their random and their planned waiting spots. */
export default function PositionMap() {
  const [layout, setLayout] = useState('planned');
  const [still] = useState(wantsLessMotion);
  const motion = useRef({ moved: 1, clock: 0 }); // moved: 0 at the random spots, 1 at the planned ones

  const { canvas, redraw } = useCanvas(({ width, height, ratio }) => {
    const margin = Math.min(48, width * 0.1);
    const project = projector(ALL, { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin });
    return { project, roads: drawRoads(roads, { width, height, ratio, project, main: '#b9cae2', small: '#dde6f2' }) };
  }, (pen, { project }, passed) => {
    const state = motion.current;
    const goal = layout === 'planned' ? 1 : 0;
    const change = still ? 1 : passed / MOVE_MS;
    state.moved = goal > state.moved ? Math.min(goal, state.moved + change) : Math.max(goal, state.moved - change);
    state.clock += passed;
    const eased = state.moved * state.moved * (3 - 2 * state.moved);

    const { trip, colour } = LAYOUTS[layout];
    if (state.moved === goal) {
      const route = trip.track.slice(0, Math.ceil(trip.responseSeconds)).map(project);
      pen.lineWidth = 6;
      pen.strokeStyle = `${colour}40`;
      pen.beginPath(); line(pen, route); pen.stroke();
      pen.lineWidth = 4;
      pen.strokeStyle = colour;
      pen.setLineDash([10, 12]);
      pen.lineDashOffset = -state.clock / 28;
      pen.beginPath(); line(pen, route); pen.stroke();
      pen.setLineDash([]);
    }
    const pulse = (state.clock % 1800) / 1800;
    ring(pen, project(patient.position), still ? 0.4 : pulse, COLOURS.red);
    badge(pen, project(patient.position), '!', { fill: COLOURS.red, stroke: COLOURS.white, ink: COLOURS.white });
    spots.current.forEach((from, i) => {
      const [a, b] = [project(from), project(spots.planned[i])];
      vehicle(pen, a.map((value, axis) => value + (b[axis] - value) * eased), { stroke: COLOURS.blue });
    });
  }, !still);
  useEffect(() => redraw(), [layout]);

  const { trip } = LAYOUTS[layout];
  return (
    <div className="map-card">
      <div className="segments" role="group" aria-label="Waiting spots">
        {Object.entries(LAYOUTS).map(([key, { name }]) => (
          <button key={key} type="button" aria-pressed={layout === key} onClick={() => setLayout(key)}>{name}</button>
        ))}
      </div>
      <canvas ref={canvas} role="img" aria-label={`Map of Indiranagar with six ambulances at ${LAYOUTS[layout].name.toLowerCase()}, and the route of the ambulance that reaches the emergency.`} />
      <p className="map-result" aria-live="polite">
        <strong>{formatDuration(trip.responseSeconds)}</strong>
        <span>minutes until the ambulance reaches this patient, with {LAYOUTS[layout].name.toLowerCase()} and normal signals</span>
      </p>
    </div>
  );
}
