import ExperimentResult from '../components/ExperimentResult.jsx';
import HomeReplay from '../components/HomeReplay.jsx';
import Logo from '../components/Logo.jsx';
import experiment from '../data/experiment.json';
import { race } from '../data/replay.json';
import { TYPES } from '../labels.js';

const CODE_URL = 'https://github.com/Kalash098676/Golden_Hours';
const { summary } = experiment;

const PARTS = [
  ['Dispatch', 'One search runs backwards from the patient over the road network and finds the ambulance that can arrive first. Critical patients go to the front of the queue.'],
  ['Routing', 'Dijkstra and A* use a hand-written priority queue and predicted travel times for each hour. An ambulance changes route only when that clearly saves time.'],
  ['Signals', 'A junction is asked for green shortly before the ambulance arrives. It still goes through yellow and all-red first, and if two ambulances disagree, the more urgent patient wins.'],
  ['Fair races', 'Both sides start with the same ambulance, hospital, traffic and signal positions. Only the green corridor differs, so it explains the whole difference.'],
];

export default function HomePage({ user }) {
  return (
    <div className="home">
      <header className="home-bar">
        <Logo />
        <nav aria-label="Site">
          <a href={CODE_URL}>Code on GitHub</a>
          <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>How much time does a green light save an ambulance?</h1>
            <p className="hero-answer"><strong>{summary.meanSavedSeconds} seconds</strong> on average, in {summary.races} simulated races.</p>
            <p>
              GoldenHour drives the same emergency twice through Indiranagar, Bengaluru: once with normal signals, and once
              with signals that turn green ahead of the ambulance.
            </p>
            <p><a className="button primary" href="#/demo">Try the live demo</a></p>
            <p className="muted">
              Here is one of those races, a {TYPES[race.type].toLowerCase()} call at {race.hour}:00. It was chosen because it
              saved {race.savedSeconds} seconds, the closest to the average.
            </p>
          </div>
          <HomeReplay />
        </section>

        <section className="home-section">
          <h2>{summary.same} of {summary.races} races saved nothing</h2>
          <p className="lead">
            Those trips met no red light, so there was nothing to gain. The corridor was faster in {summary.faster} races
            and slower in {summary.slower === 0 ? 'none' : summary.slower}.
          </p>
          <ExperimentResult />
        </section>

        <section className="home-section">
          <h2>What runs underneath</h2>
          <dl className="parts">
            {PARTS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
        </section>

        <section className="home-section">
          <h2>What this does not prove</h2>
          <p className="lead">
            Roads, signal locations and hospital names come from OpenStreetMap. Traffic, ambulances, patients, beds and
            signal timings are simulated. On the normal side the ambulance waits at every red light, while real crews often
            pass carefully, so the saving may be overstated. The extra wait for other drivers is not counted.
          </p>
        </section>
      </main>

      <footer className="home-foot muted">
        Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL
      </footer>
    </div>
  );
}
