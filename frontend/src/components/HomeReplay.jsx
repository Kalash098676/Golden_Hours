import { useEffect, useRef, useState } from 'react';
import { race, roads } from '../data/replay.json';
import { formatDuration, STATUSES } from '../labels.js';
import { lightAt, phaseAt, projector, trackPosition } from '../map/replay.js';

const { normal, corridor, patient } = race;
const SPEED = 30;
const ON_SCENE_SPEED = 120; // nothing moves while the crew treats the patient
const END_PAUSE_MS = 4000;
const LENGTH = normal.totalSeconds; // the normal side is the slower one
const COLOURS = { red: '#ff5a52', yellow: '#ffc83d', green: '#4fd17f', corridor: '#4cc9f0', normal: '#a9b4bf', ink: '#04121a', text: '#eaf0f5' };
const SIDES = [
  { key: 'normal', name: 'Normal signals', data: normal },
  { key: 'corridor', name: 'Green corridor', data: corridor },
];

const describe = (kind) => ({ RED: 'Waiting at red', DONE: 'At the hospital' })[kind] ?? STATUSES[kind];

/** Draws all roads once. Each frame then only copies the picture. */
function drawRoads(width, height, ratio, project) {
  const canvas = document.createElement('canvas');
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const pen = canvas.getContext('2d');
  pen.scale(ratio, ratio);
  pen.lineCap = 'round';
  for (const main of [false, true]) {
    pen.strokeStyle = main ? '#3b4b5a' : '#202b36';
    pen.lineWidth = main ? 2.5 : 1;
    pen.beginPath();
    for (const road of roads) if (road.main === main) line(pen, road.line.map(project));
    pen.stroke();
  }
  return canvas;
}

function line(pen, points) {
  points.forEach(([x, y], i) => (i === 0 ? pen.moveTo(x, y) : pen.lineTo(x, y)));
}

function badge(pen, [x, y], text, { fill, stroke, ink }) {
  pen.beginPath();
  pen.arc(x, y, 12, 0, 2 * Math.PI);
  pen.fillStyle = fill;
  pen.fill();
  if (stroke) {
    pen.strokeStyle = stroke;
    pen.lineWidth = 2;
    pen.stroke();
  }
  pen.fillStyle = ink;
  pen.fillText(text, x, y + 0.5);
}

function vehicle(pen, [x, y], colour, waiting) {
  pen.beginPath();
  pen.roundRect(x - 11, y - 8, 22, 16, 4);
  pen.fillStyle = colour;
  pen.fill();
  pen.strokeStyle = waiting ? COLOURS.red : COLOURS.ink;
  pen.lineWidth = waiting ? 3 : 2;
  pen.stroke();
  pen.fillStyle = COLOURS.ink; // a cross
  pen.fillRect(x - 5, y - 1.5, 10, 3);
  pen.fillRect(x - 1.5, y - 5, 3, 10);
}

/** The same shapes as on the live map: red square, yellow diamond, green circle. */
function light(pen, [x, y], colour) {
  pen.beginPath();
  if (colour === 'green') pen.arc(x, y, 6, 0, 2 * Math.PI);
  else if (colour === 'red') pen.rect(x - 5.5, y - 5.5, 11, 11);
  else {
    pen.moveTo(x, y - 8); pen.lineTo(x + 8, y); pen.lineTo(x, y + 8); pen.lineTo(x - 8, y);
    pen.closePath();
  }
  pen.fillStyle = COLOURS[colour];
  pen.fill();
  pen.strokeStyle = COLOURS.ink;
  pen.lineWidth = 2;
  pen.stroke();
}

/** Plays one recorded race. Both trips use the same roads, so they share a map. */
export default function HomeReplay() {
  const canvas = useRef(null);
  const strips = useRef(null);
  const time = useRef(0);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const element = canvas.current;
    const pen = element.getContext('2d');
    const bars = strips.current; // kept, because the last frame can come after the page has gone
    const clocks = [...bars.querySelectorAll('[data-clock]')];
    const states = [...bars.querySelectorAll('[data-state]')];
    let scene = null;
    let frame = 0;
    let previous = null;
    let endedAt = null;

    function resize() {
      const { clientWidth: width, clientHeight: height } = element;
      if (width === 0 || height === 0) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      element.width = width * ratio;
      element.height = height * ratio;
      const margin = Math.min(70, width * 0.12);
      const project = projector([...normal.track, patient], {
        x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin,
      });
      scene = { ratio, project, roads: drawRoads(width, height, ratio, project) };
      draw();
    }

    function draw() {
      const { ratio, project, roads: background } = scene;
      const now = time.current;
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, element.width, element.height);
      pen.drawImage(background, 0, 0);
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.lineJoin = 'round';
      pen.lineCap = 'round';
      pen.font = '600 13px Barlow, sans-serif';
      pen.textAlign = 'center';
      pen.textBaseline = 'middle';

      // The whole route faintly, then the part each ambulance has driven.
      const parts = [
        [corridor.track.length, 6, 'rgb(76 201 240 / 0.22)', corridor.track],
        [Math.ceil(now), 4, COLOURS.corridor, corridor.track],
      ];
      for (const [end, thickness, colour, track] of parts) {
        pen.beginPath();
        line(pen, track.slice(0, end).map(project));
        pen.lineWidth = thickness;
        pen.strokeStyle = colour;
        pen.stroke();
      }
      // The signals are drawn as the ambulance that is still driving sees them.
      const seen = now < corridor.totalSeconds ? corridor : normal;
      for (const { position, changes } of seen.lights) light(pen, project(position), lightAt(changes, now));

      if (now < corridor.phases.find(({ kind }) => kind === 'TO_HOSPITAL').from) {
        badge(pen, project(patient), 'P', { fill: COLOURS.text, ink: COLOURS.ink });
      }
      badge(pen, project(corridor.track.at(-1)), 'H', { fill: '#0d1319', stroke: COLOURS.text, ink: COLOURS.text });
      for (const { key, data } of SIDES) {
        vehicle(pen, project(trackPosition(data.track, now)), COLOURS[key], phaseAt(data.phases, now) === 'RED');
      }

      bars.style.setProperty('--now', `${(100 * now) / LENGTH}%`);
      SIDES.forEach(({ data }, i) => {
        clocks[i].textContent = formatDuration(Math.min(now, data.totalSeconds));
        states[i].textContent = describe(phaseAt(data.phases, now));
      });
    }

    function step(stamp) {
      const passed = Math.min(stamp - (previous ?? stamp), 100); // a hidden tab must not jump ahead
      previous = stamp;
      if (time.current >= LENGTH) {
        endedAt ??= stamp;
        if (stamp - endedAt > END_PAUSE_MS) {
          time.current = 0;
          endedAt = null;
        }
      } else {
        const speed = phaseAt(normal.phases, time.current) === 'ON_SCENE' ? ON_SCENE_SPEED : SPEED;
        time.current = Math.min(LENGTH, time.current + (passed / 1000) * speed);
      }
      if (scene) draw();
      frame = requestAnimationFrame(step);
    }

    const observer = new ResizeObserver(resize);
    observer.observe(element);
    if (playing) frame = requestAnimationFrame(step);
    else if (time.current === 0) time.current = LENGTH; // without motion, show the result
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [playing]);

  function toggle() {
    if (!playing && time.current >= LENGTH) time.current = 0;
    setPlaying(!playing);
  }

  return (
    <div className="replay">
      <canvas ref={canvas} role="img" aria-label="Map of Indiranagar. Two ambulances drive the same route, and the one with normal signals waits at a red light." />
      <div className="replay-strips" ref={strips}>
        {SIDES.map(({ key, name, data }) => (
          <div key={key} className={`strip strip-${key}`}>
            <div className="strip-head">
              <strong>{name}</strong>
              <span className="muted" data-state />
              <span className="strip-clock" data-clock>0:00</span>
            </div>
            <div
              className="strip-bar"
              role="img"
              aria-label={`${name}: ${formatDuration(data.totalSeconds)} in total, ${formatDuration(data.secondsAtRed)} waiting at red`}
            >
              {data.phases.map(({ kind, from, to }) => (
                <span key={from} className={`strip-${kind.toLowerCase()}`} style={{ left: `${(100 * from) / LENGTH}%`, width: `${(100 * (to - from)) / LENGTH}%` }} />
              ))}
            </div>
          </div>
        ))}
        <div className="replay-foot">
          <ul className="strip-key">
            <li><i className="strip-to_patient" />Driving</li>
            <li><i className="strip-on_scene" />With the patient</li>
            <li><i className="strip-red" />Waiting at red</li>
          </ul>
          <button type="button" onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
        </div>
      </div>
    </div>
  );
}
