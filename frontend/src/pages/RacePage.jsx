import { useEffect, useRef, useState } from 'react';
import { getNetwork, startRace } from '../api/rest.js';
import { openSocket } from '../api/socket.js';
import BarChart from '../components/charts/BarChart.jsx';
import DayResult from '../components/DayResult.jsx';
import PageHead from '../components/PageHead.jsx';
import RaceMap from '../components/RaceMap.jsx';
import { useAttempt } from '../hooks/useAttempt.js';
import { formatDuration, formatSeconds, RACE_SERIES, SEVERITIES, TYPES } from '../labels.js';

import planner from '../data/planner.json';
import { bestOf, PLANNERS } from '../dayStudy.js';

const fastest = bestOf(planner, PLANNERS, 'normal', 'meanResponse');
// Is the fastest one really faster than the one in use, or could it be luck?
const isClear = planner.conditions.normal.comparisons.find(({ from, to }) => from === planner.chosen && to === fastest)?.meanResponse.significant;
const randomPlace = ({ junctions }) => junctions[Math.floor(Math.random() * junctions.length)].position;

export default function RacePage({ onConnection }) {
  const socket = useRef(null);
  const raceId = useRef(null);
  const [network, setNetwork] = useState(null);
  const [place, setPlace] = useState(null);
  const [race, setRace] = useState(null); // newest race.state from the server
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const { error, setError, attempt } = useAttempt();

  useEffect(() => {
    let active = true;
    attempt(getNetwork).then((loaded) => { 
      if (!active || !loaded) return;
      setNetwork(loaded);
      setPlace((chosen) => chosen ?? randomPlace(loaded)); // ready to start at once
    });
    socket.current = openSocket({
      onStatus: onConnection,
      onMessage({ type, payload }) {
        // After a reconnect, ask for the race again.
        if (type === 'auth.ok' && raceId.current) socket.current.send('race.subscribe', { raceId: raceId.current });
        else if (type === 'race.state' && payload.raceId === raceId.current) setRace(payload);
        else if (type === 'race.finished' && payload.id === raceId.current) {
          setResult(payload);
          setRunning(false);
        } else if (type === 'error') {
          setError(payload.message);
          setRunning(false);
        }
      },
    });
    return () => {
      active = false;
      socket.current.close();
      onConnection(null);
    };
  }, [attempt, onConnection, setError]);

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setRunning(true);
    setResult(null);
    setRace(null);
    const started = await attempt(() => startRace({
      position: place,
      type: form.get('type'),
      severity: Number(form.get('severity')),
      speed: Number(form.get('speed')),
      ...(form.get('seed') !== '' && { seed: Number(form.get('seed')) }),
    }));
    if (!started) {
      setRunning(false);
      return;
    }
    raceId.current = started.id;
    socket.current.send('race.subscribe', { raceId: started.id });
  }

  function pickPlace(position) {
    if (running) return;
    setPlace(position);
    setRace(null);
    setResult(null);
  }

  const side = (name) => ({ side: race?.[name] ?? null, raceId: race?.raceId, network, place, onPick: pickPlace });
  const saved = result?.savedSeconds ?? 0;

  return (
    <main className="page race-page">
      <PageHead title="Race">The same emergency twice: once with normal signals, once with the green corridor. Critical patients get the full corridor, serious ones only a longer green, and normal ones no help.</PageHead>
      <section>
      <form className="race-form" onSubmit={submit}>
        <label>Type
          <select name="type" disabled={running}>{Object.entries(TYPES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
        </label>
        <label>Severity
          <select name="severity" disabled={running}>{Object.entries(SEVERITIES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
        </label>
        <label>Speed
          <select name="speed" defaultValue="10" disabled={running}>{[5, 10, 30].map((speed) => <option key={speed} value={speed}>{speed}x</option>)}</select>
        </label>
        <label>Seed
          <input name="seed" type="number" min="0" max="999999" step="1" placeholder="Random" disabled={running} />
        </label>
        <button type="button" disabled={!network || running} onClick={() => pickPlace(randomPlace(network))}>Random place</button>
        <button type="submit" className="primary" disabled={!place || !network || running}>{running ? 'Racing…' : 'Start race'}</button>
        <p className="muted" role="status">
          {!running && 'Click either map to move the patient.'}
          {race && ` This race uses seed ${race.seed}.`}
        </p>
      </form>
      </section>
      {error && <p className="error" role="alert">{error}</p>}

      {result && (
        <section className="race-result" role="status">
          <h2>{saved > 0 ? `The green corridor saved ${formatSeconds(saved)}` : 'No time saved in this race'}</h2>
          <p className="muted">
            {(100 * saved / result.normal.totalSeconds).toFixed(1)}% of the normal trip. Both sides used {result.normal.hospitalName}.
          </p>
          <BarChart
            title="Total trip time"
            rowHeading="Measure"
            series={RACE_SERIES}
            rows={[
              { key: 'total', label: 'Total trip', values: [result.normal.totalSeconds, result.corridor.totalSeconds] },
              { key: 'red', label: 'Waiting at red', values: [result.normal.secondsAtRed, result.corridor.secondsAtRed] },
            ]}
            format={formatDuration}
          />
        </section>
      )}

      <div className="race-maps">
        <RaceMap title="Normal signals" {...side('normal')} />
        <RaceMap title="Green corridor" {...side('corridor')} />
      </div>

      <section>
        <h2>What this comparison assumes</h2>
        <p className="muted">
          Both sides use the same ambulance, hospital, roads, traffic, start time and seed. Only the signals behave
          differently. On the normal side the ambulance waits at every red light. Real ambulances often pass red lights
          carefully, so this may overstate the time saved. This is a simulation, not evidence of real savings.
        </p>
      </section>

      <section>
        <h2>Which way of waiting is fastest?</h2>
        <p className="muted">A race measures the signals. This saved experiment measures where free ambulances wait between calls, with green lights in every case.</p>
        <p className="verdict"><strong>{PLANNERS[fastest]}</strong> had the shortest average response on a normal day. GoldenHour uses “{PLANNERS[planner.chosen]}”{fastest !== planner.chosen && `: ${isClear ? '' : 'the difference could be luck, and '}it needs much less driving without a patient`}. Look at both under “Show”.</p>
        <DayResult study={planner} names={PLANNERS} best={planner.chosen} />
      </section>
    </main>
  );
}
