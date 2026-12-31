import { useEffect, useRef, useState } from 'react';
import { roads } from '../../data/replay.json';
import scenarios from '../../data/scenarios.json';
import { formatDuration } from '../../labels.js';
import { badge, COLOURS, drawRoads, light, line, ring, vehicle } from '../../map/drawCity.js';
import { lightAt, phaseAt, projector, trackPosition } from '../../map/replay.js';
import { CASES } from './cases.js';
import { useCanvas, wantsLessMotion } from './hooks.js';

const { cases, spots, patient } = scenarios;
const SPEED = 20;
const ON_SCENE_SPEED = 120; // nothing moves while the crew treats the patient
const LONGEST = Math.max(...CASES.map(({ key }) => cases[key].totalSeconds));
const PLACES = [patient.position, ...Object.values(cases).flatMap(({ track }) => track)];
const PHASES = {
  TO_PATIENT: 'Driving to the patient',
  RED: 'Waiting at a red light',
  ON_SCENE: 'Helping the patient',
  TO_HOSPITAL: 'Driving to the hospital',
  DONE: 'Arrived at the hospital',
};
const LIGHT_NAMES = { red: 'Red', yellow: 'Yellow', green: 'Green' };

/** Plays the same emergency in the four cases, exactly as the simulation engine recorded them. */
export default function ScenarioPlayer() {
  const [chosen, setChosen] = useState('current');
  const [playing, setPlaying] = useState(() => !wantsLessMotion());
  const [now, setNow] = useState({ second: 0, phase: 'TO_PATIENT', lights: [] });
  const time = useRef(0);
  const clock = useRef(0);
  const tabs = useRef(null);
  const trip = cases[chosen];
  // Grey would look like a road on the dark map.
  const colour = chosen === 'current' ? '#dfe5f3' : CASES.find(({ key }) => key === chosen).colour;

  /** Writes the state that the panel shows, but only when something in it has changed. */
  function report() {
    const next = {
      second: time.current >= trip.totalSeconds ? trip.totalSeconds : Math.floor(time.current),
      phase: phaseAt(trip.phases, time.current),
      lights: trip.lights.map(({ changes }) => lightAt(changes, time.current)),
    };
    setNow((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }

  const { canvas, redraw } = useCanvas(({ width, height, ratio }) => {
    const margin = Math.min(60, width * 0.12, height * 0.12);
    const project = projector(PLACES, { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin });
    return { project, roads: drawRoads(roads, { width, height, ratio, project, main: '#3b4f86', small: '#1b2544' }) };
  }, (pen, { project, width, height }, passed) => {
    if (playing && time.current < trip.totalSeconds) {
      const speed = phaseAt(trip.phases, time.current) === 'ON_SCENE' ? ON_SCENE_SPEED : SPEED;
      time.current = Math.min(trip.totalSeconds, time.current + (passed / 1000) * speed);
      report();
      if (time.current >= trip.totalSeconds) setPlaying(false);
    }
    clock.current += passed;
    const second = time.current;
    const phase = phaseAt(trip.phases, second);
    const track = trip.track.map(project);

    pen.lineWidth = 12; pen.strokeStyle = `${colour}38`;
    pen.beginPath(); line(pen, track); pen.stroke();
    pen.lineWidth = 5; pen.strokeStyle = colour;
    pen.beginPath(); line(pen, track.slice(0, Math.max(1, Math.ceil(second)))); pen.stroke();

    const layout = chosen === 'current' || chosen === 'corridorOnly' ? spots.current : spots.planned;
    const start = trip.track[0];
    const own = layout.reduce((best, spot) => (distance(spot, start) < distance(best, start) ? spot : best));
    // The map is a close-up of the trip. An ambulance at its edge would be cut in half, so only whole ones are drawn.
    const inView = ([x, y]) => x > 16 && y > 16 && x < width - 16 && y < height - 16;
    for (const spot of layout) if (spot !== own && inView(project(spot))) vehicle(pen, project(spot), { fill: '#8a97b5', cross: '#1b2544', size: 0.7 });
    for (const { position, changes } of trip.lights) light(pen, project(position), lightAt(changes, second));
    if (phase === 'TO_PATIENT' || phase === 'RED') ring(pen, project(patient.position), playing ? (clock.current % 1500) / 1500 : 0.4, COLOURS.red);
    badge(pen, project(patient.position), '!', { fill: COLOURS.red, stroke: COLOURS.white, ink: COLOURS.white });
    const [hospitalX, hospitalY] = track.at(-1);
    badge(pen, [hospitalX, hospitalY - (phase === 'DONE' ? 32 : 0)], 'H', { fill: COLOURS.white, stroke: COLOURS.blue, ink: COLOURS.blue, size: 15 });
    vehicle(pen, project(trackPosition(trip.track, second)), { stroke: phase === 'RED' ? COLOURS.red : COLOURS.ink, size: 1.15 });
  }, playing);

  useEffect(() => {
    report();
    redraw();
  }, [chosen, playing]);

  function choose(key) {
    setChosen(key);
    time.current = wantsLessMotion() ? cases[key].totalSeconds : 0;
    setPlaying(!wantsLessMotion());
  }
  function onKey(event) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (CASES.findIndex(({ key }) => key === chosen) + step + CASES.length) % CASES.length;
    choose(CASES[next].key);
    tabs.current.children[next].focus();
  }
  function toggle() {
    if (!playing && time.current >= trip.totalSeconds) time.current = 0;
    setPlaying(!playing);
  }

  const finished = now.phase === 'DONE';
  let buttonText = playing ? 'Pause' : 'Play';
  if (!playing && finished) buttonText = 'Play again';
  return (
    <div className="player">
      <div className="player-tabs" role="tablist" aria-label="Scenarios" ref={tabs} onKeyDown={onKey}>
        {CASES.map(({ key, name, detail, colour: own }) => (
          <button key={key} type="button" role="tab" id={`tab-${key}`} aria-controls="player-panel" aria-selected={chosen === key} tabIndex={chosen === key ? 0 : -1} style={{ '--own': own }} onClick={() => choose(key)}>
            <strong>{name}</strong><span>{detail}</span>
          </button>
        ))}
      </div>
      <div className="player-body" id="player-panel" role="tabpanel" aria-labelledby={`tab-${chosen}`}>
        <div className="player-map">
          <canvas ref={canvas} role="img" aria-label="Map of Indiranagar: the ambulance drives from its waiting spot to the emergency, then to the hospital." />
          <ul className="player-key">
            <li><i className="key-ambulance" />Ambulance</li><li><i className="key-patient">!</i>Emergency</li><li><i className="key-hospital">H</i>Hospital</li>
          </ul>
        </div>
        <div className="player-side">
          <p className={`player-phase phase-${now.phase.toLowerCase()}`}>{PHASES[now.phase]}</p>
          <p className="player-clock">{formatDuration(now.second)}<span>since the call</span></p>
          <ol className="player-lights" aria-label="Traffic lights on the route">
            {now.lights.map((state, i) => <li key={i} className={`state-${state}`}><i />Light {i + 1}<strong>{LIGHT_NAMES[state]}</strong></li>)}
          </ol>
          <div className="player-times">
            <h3>Total time for this patient</h3>
            {CASES.map(({ key, name, colour: own }) => {
              const total = cases[key].totalSeconds;
              const shown = key === chosen ? Math.min(now.second, total) : total;
              return (
                <div key={key} className={key === chosen ? 'time-row current' : 'time-row'}>
                  <span>{name}</span><strong>{formatDuration(total)}</strong>
                  <div className="time-bar"><i style={{ width: `${(100 * total) / LONGEST}%`, background: own, opacity: 0.28 }} /><i style={{ width: `${(100 * shown) / LONGEST}%`, background: own }} /></div>
                </div>
              );
            })}
          </div>
          <button type="button" className="player-button" onClick={toggle}>{buttonText}</button>
        </div>
      </div>
      <p className="player-note">
        A recorded run of the GoldenHour engine at {SPEED}× speed, faster while the crew helps the patient (3 minutes in every case).
        This patient was picked because the four times are closest to the averages of all test patients. Simulated: no real signal is controlled.
      </p>
    </div>
  );
}

const distance = ([a, b], [c, d]) => (a - c) ** 2 + (b - d) ** 2;
