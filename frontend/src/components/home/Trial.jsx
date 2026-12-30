import { useEffect, useRef, useState } from 'react';
import { roads } from '../../data/replay.json';
import { formatDuration, TYPES } from '../../labels.js';
import { badge, COLOURS, drawRoads, light, line, ring, vehicle } from '../../map/drawCity.js';
import { lightAt, phaseAt, projector, trackPosition } from '../../map/replay.js';
import { useCanvas, wantsLessMotion } from './hooks.js';

const SPEED = 40;
const TRAFFIC = { quiet: ['Quiet', '03:00'], usual: ['Usual', '14:00'], heavy: ['Heavy', '18:00, all roads 1.5 times slower'] };
const WAYS = {
  usual: { name: 'Usual way', detail: 'Ambulances wait at hospitals, normal signals', colour: '#d6803a' },
  planned: { name: 'GoldenHour', detail: 'Planned waiting spots, lights turn green', colour: '#38acd9' },
};
const PHASES = { TO_PATIENT: 'To the patient', RED: 'Waiting at red', ON_SCENE: 'With the patient', TO_HOSPITAL: 'To the hospital', DONE: 'At the hospital' };
const CORNERS = roads.flatMap((road) => road.line);
const randomSeed = () => 1 + Math.floor(Math.random() * 1e6);
const anyType = () => Object.keys(TYPES)[Math.floor(Math.random() * Object.keys(TYPES).length)];

/** One simulated patient of the visitor's choice, handled in both ways at the same time. */
export default function Trial() {
  const [traffic, setTraffic] = useState('usual');
  const [choice, setChoice] = useState(null); // the patient: { seed, type, position? }
  const [trial, setTrial] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const time = useRef(0);
  const pulse = useRef(0);
  const worker = useRef(null);
  const asked = useRef(0);
  const view = useRef(null);
  const end = trial ? Math.max(trial.usual.totalSeconds, trial.planned.totalSeconds) : 0;

  const stopWorker = () => { worker.current?.terminate(); worker.current = null; };
  useEffect(() => stopWorker, []);

  function ask(patient, level) {
    setChoice(patient);
    setTraffic(level);
    setProblem('');
    setBusy(true);
    const failed = () => { stopWorker(); setBusy(false); setProblem('The simulation could not load. Check your connection and try again.'); };
    if (!worker.current) {
      worker.current = new Worker(new URL('../../demo/trialWorker.js', import.meta.url), { type: 'module' });
      worker.current.onerror = failed;
      worker.current.onmessage = ({ data: { id, result, error } }) => {
        if (id !== asked.current) return; // a newer question is on its way
        setBusy(false);
        if (error) {
          if (error.includes('too far')) setProblem('That point is too far from the roads. Click closer to a street.');
          else failed();
          return;
        }
        const still = wantsLessMotion();
        time.current = still ? Math.max(result.usual.totalSeconds, result.planned.totalSeconds) : 0;
        setNow(time.current);
        setTrial(result);
        setPlaying(!still);
      };
    }
    worker.current.postMessage({ id: ++asked.current, choice: { ...patient, traffic: level } });
  }

  const { canvas, redraw } = useCanvas(({ width, height, ratio }) => {
    const project = projector(CORNERS, { x: 16, y: 16, width: width - 32, height: height - 32 });
    view.current = project;
    return { project, roads: drawRoads(roads, { width, height, ratio, project, main: '#40558f', small: '#22305a' }) };
  }, (pen, { project }, passed) => {
    if (!trial) return;
    if (playing) {
      time.current = Math.min(end, time.current + (passed / 1000) * SPEED);
      setNow(Math.floor(time.current));
      if (time.current >= end) { setPlaying(false); setNow(end); }
    }
    pulse.current = (pulse.current + passed) % 1500;
    const second = time.current;
    const patient = project(trial.patient.position);
    for (const [key, { colour }] of Object.entries(WAYS)) {
      const { track, options } = trial[key];
      const points = track.map(project);
      const wide = key === 'usual' ? 9 : 4; // where both take the same road, both stay visible
      pen.strokeStyle = `${colour}40`; pen.lineWidth = wide;
      pen.beginPath(); line(pen, points); pen.stroke();
      pen.strokeStyle = colour;
      pen.beginPath(); line(pen, points.slice(0, Math.max(1, Math.ceil(second)))); pen.stroke();
      for (const { position } of options.slice(1)) vehicle(pen, project(position), { fill: colour, cross: COLOURS.ink, size: 0.62 });
    }
    for (const { position, changes } of trial.planned.lights) light(pen, project(position), lightAt(changes, second));
    if (second < trial.usual.responseSeconds) ring(pen, patient, playing ? pulse.current / 1500 : 0.4, COLOURS.red);
    badge(pen, patient, '!', { fill: COLOURS.red, stroke: COLOURS.white, ink: COLOURS.white });
    for (const key of Object.keys(WAYS)) badge(pen, project(trial[key].track.at(-1)), 'H', { fill: COLOURS.white, stroke: COLOURS.white, ink: COLOURS.ink });
    for (const [key, { colour }] of Object.entries(WAYS)) vehicle(pen, project(trackPosition(trial[key].track, second)), { stroke: colour, size: 1.15 });
  }, playing);
  useEffect(() => { redraw(); }, [trial, playing]);

  function clickMap({ nativeEvent: { offsetX, offsetY } }) {
    if (!view.current) return;
    const [[x0, y0], [x1, y1]] = [view.current([12.97, 77.63]), view.current([12.98, 77.64])];
    const position = [12.97 + (0.01 * (offsetY - y0)) / (y1 - y0), 77.63 + (0.01 * (offsetX - x0)) / (x1 - x0)];
    ask({ seed: randomSeed(), type: anyType(), position }, traffic);
  }
  function replay() {
    if (now >= end) { time.current = 0; setNow(0); }
    setPlaying(!playing);
  }

  const finished = trial && now >= end;
  return (
    <div className="trial">
      <div className="trial-controls">
        <button type="button" className="trial-start" disabled={busy} onClick={() => ask({ seed: randomSeed(), type: anyType() }, traffic)}>{busy ? 'Calculating…' : 'Generate an emergency'}</button>
        <fieldset>
          <legend>Traffic</legend>
          <div className="segments">
            {Object.entries(TRAFFIC).map(([key, [name, detail]]) => (
              <button key={key} type="button" aria-pressed={key === traffic} title={detail} onClick={() => (choice ? ask(choice, key) : setTraffic(key))}>{name}</button>
            ))}
          </div>
        </fieldset>
        <p className="small">{TRAFFIC[traffic][1]}. {choice ? 'The patient stays the same when you change it.' : 'You can also click on the map.'}</p>
      </div>

      <div className="trial-body">
        <div className="trial-map">
          <canvas ref={canvas} onClick={clickMap} role="img" aria-label="Map of Indiranagar. Click a street to place a simulated patient there, or use the button above." />
          {!trial && !busy && !problem && <p className="trial-hint">Click a street to place a patient</p>}
          {trial && <button type="button" className="trial-replay" onClick={replay}>{playing ? 'Pause' : finished ? 'Play again' : 'Play'}</button>}
        </div>

        <div className="trial-side">
          {problem && <p role="alert" className="trial-problem">{problem}</p>}
          <p className="player-clock">{formatDuration(now)}<span>{trial ? `since the call: ${TYPES[trial.patient.type].toLowerCase()}, critical` : 'no patient yet'}</span></p>
          {Object.entries(WAYS).map(([key, { name, detail, colour }]) => {
            const way = trial?.[key];
            return (
              <section key={key} className="trial-way" style={{ '--own': colour }} aria-label={name}>
                <h3>{name}</h3>
                <p>{detail}</p>
                {way ? (
                  <>
                    <p className="trial-phase">{PHASES[phaseAt(way.phases, now)]}</p>
                    <dl>
                      <div><dt>At patient</dt><dd>{formatDuration(way.responseSeconds)}</dd></div>
                      <div><dt>At red lights</dt><dd>{formatDuration(way.secondsAtRed)}</dd></div>
                      <div><dt>At hospital</dt><dd>{formatDuration(way.totalSeconds)}</dd></div>
                    </dl>
                    <p className="small">Closest free ambulances: {way.options.slice(0, 3).map(({ code, seconds }, i) => `${code} ${seconds === null ? 'no road' : formatDuration(seconds)}${i === 0 ? ' (sent)' : ''}`).join(', ')}</p>
                  </>
                ) : <div className={busy ? 'skeleton' : 'trial-empty'} aria-hidden="true" />}
              </section>
            );
          })}
        </div>
      </div>
      <p className="trial-result" role="status">{trial && !busy && <><strong>{verdict(trial)}</strong> The quickest route came from checking {trial.search.astar} of {trial.search.places.toLocaleString('en-IN')} crossings with A*. Dijkstra needed {trial.search.dijkstra} for an equally quick one.</>}</p>
      <p className="small">This runs the real GoldenHour engine in your browser at {SPEED}× speed. Patients, traffic and signals are simulated. One patient proves little: planned spots help on average, but some patients wait longer.</p>
    </div>
  );
}

/** Says who was faster, also when it was not GoldenHour. */
export function verdict({ usual, planned }) {
  const saved = Math.round(usual.responseSeconds - planned.responseSeconds);
  if (saved === 0) return 'Both ways reach this patient equally fast.';
  return saved > 0 ? `GoldenHour reaches this patient ${saved} s sooner.` : `GoldenHour reaches this patient ${-saved} s later.`;
}
