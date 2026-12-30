import { useEffect, useRef, useState } from 'react';
import { roads } from '../../data/replay.json';
import scenarios from '../../data/scenarios.json';
import { formatDuration } from '../../labels.js';
import { badge, COLOURS, drawRoads, light, line, ring, vehicle } from '../../map/drawCity.js';
import { greenSince, lightAt, phaseAt, projector, trackPosition } from '../../map/replay.js';
import { useCanvas, wantsLessMotion } from './hooks.js';

const { cases: { current, both: trip }, spots, patient } = scenarios;
const ROUTE = '#4cc9f0';
const SPEED = 14;
const ON_SCENE_SPEED = 120; // nothing moves while the crew treats the patient
const REST_SECONDS = 45; // of the recording, shown at the hospital before the trip starts again
const RIPPLE_SECONDS = 14; // of the recording, after a light turns green
const PHASES = {
  TO_PATIENT: 'To the patient', RED: 'Waiting at red', ON_SCENE: 'Helping the patient', TO_HOSPITAL: 'To the hospital', DONE: 'At the hospital',
};

/** The background of the first screen: one recorded trip with both ideas, again and again. */
export default function HeroMap() {
  const [playing, setPlaying] = useState(() => !wantsLessMotion());
  const time = useRef(playing ? 0 : trip.totalSeconds);
  const pulse = useRef(0);
  const flow = useRef(0);
  const [now, setNow] = useState({ second: Math.floor(time.current), phase: phaseAt(trip.phases, time.current) });

  const { canvas, redraw } = useCanvas(({ width, height, ratio }) => {
    // Beside the text on wide screens, and in a box of its own on narrow ones.
    const wide = width > 1080;
    const area = wide
      ? { x: width * 0.52, y: 60, width: width * 0.42, height: height - 230 }
      : { x: 40, y: 34, width: width - 80, height: height - 68 };
    const project = projector([patient.position, ...trip.track], area);
    return { project, roads: drawRoads(roads, { width, height, ratio, project, main: '#40558f', small: '#22305a' }) };
  }, (pen, { project }, passed) => {
    if (playing) {
      time.current += (passed / 1000) * (phaseAt(trip.phases, time.current) === 'ON_SCENE' ? ON_SCENE_SPEED : SPEED);
      if (time.current > trip.totalSeconds + REST_SECONDS) time.current = 0;
      pulse.current = (pulse.current + passed) % 1500;
      flow.current = (flow.current + passed * 0.05) % 28;
    }
    const second = Math.min(time.current, trip.totalSeconds);
    const phase = phaseAt(trip.phases, second);
    const shown = Math.floor(second);
    if (shown !== now.second || phase !== now.phase) setNow({ second: shown, phase });

    const track = trip.track.map(project);
    pen.strokeStyle = `${ROUTE}2e`; pen.lineWidth = 16;
    pen.beginPath(); line(pen, track); pen.stroke();
    // Short dashes run ahead of the ambulance, to show where it is going.
    pen.strokeStyle = `${ROUTE}99`; pen.lineWidth = 3;
    pen.setLineDash([8, 20]); pen.lineDashOffset = -flow.current;
    pen.beginPath(); line(pen, track.slice(Math.min(Math.floor(second), track.length - 1))); pen.stroke();
    pen.setLineDash([]);
    pen.shadowColor = ROUTE; pen.shadowBlur = 20;
    pen.strokeStyle = ROUTE; pen.lineWidth = 6;
    pen.beginPath(); line(pen, track.slice(0, Math.max(1, Math.ceil(second)))); pen.stroke();
    pen.shadowBlur = 0;

    for (const spot of spots.planned) vehicle(pen, project(spot), { fill: COLOURS.slate, cross: '#22305a', size: 0.7 });
    for (const { position, changes } of trip.lights) {
      const since = greenSince(changes, second);
      if (playing && since !== null && since < RIPPLE_SECONDS) ring(pen, project(position), since / RIPPLE_SECONDS, COLOURS.green, 44);
      light(pen, project(position), lightAt(changes, second));
    }
    const place = project(patient.position);
    if (phase === 'TO_PATIENT' || phase === 'RED') ring(pen, place, playing ? pulse.current / 1500 : 0.4, COLOURS.red);
    badge(pen, place, '!', { fill: COLOURS.red, stroke: COLOURS.white, ink: COLOURS.white, size: 15 });
    if (phase === 'DONE') ring(pen, track.at(-1), playing ? pulse.current / 1500 : 0.4, ROUTE, 40);
    badge(pen, track.at(-1), 'H', { fill: COLOURS.white, stroke: COLOURS.white, ink: COLOURS.ink, size: 16 });
    vehicle(pen, project(trackPosition(trip.track, second)), { size: 1.4 });
  }, playing);
  useEffect(() => { redraw(); }, [playing]);

  return (
    <>
      <div className="hero-map">
        <canvas ref={canvas} role="img" aria-label="Map of Indiranagar: an ambulance drives to a patient and on to a hospital, and the traffic lights on its way turn green before it arrives" />
      </div>
      <div className="hero-live" role="group" aria-label="One recorded, simulated trip">
        <dl>
          <div><dt>Since the call</dt><dd>{formatDuration(now.phase === 'DONE' ? trip.totalSeconds : now.second)}</dd></div>
          <div className="hero-phase"><dt>Ambulance</dt><dd>{PHASES[now.phase]}</dd></div>
          <div><dt>Usual spots and signals</dt><dd>{formatDuration(current.totalSeconds)}</dd></div>
          <div className="hero-best"><dt>With GoldenHour</dt><dd>{formatDuration(trip.totalSeconds)}</dd></div>
        </dl>
        <button type="button" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
      </div>
    </>
  );
}
