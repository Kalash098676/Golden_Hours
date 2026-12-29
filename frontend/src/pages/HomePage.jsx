import FourCases from '../components/FourCases.jsx';
import HomeReplay from '../components/HomeReplay.jsx';
import Logo from '../components/Logo.jsx';
import cost from '../data/cost.json';
import experiment from '../data/experiment.json';
import placement from '../data/placement.json';
import { race } from '../data/replay.json';

const CODE_URL = 'https://github.com/Kalash098676/Golden_Hours';
const { summary } = experiment;
const { cases, savedComparedWithCurrent, savedComparedWithRandom, testPatients, randomLayouts } = placement;
const { waits, careful } = cost.driving;
const lead = waits.leads.find(({ leadSeconds }) => leadSeconds === waits.recommendedLead);
const longLead = waits.leads.find(({ leadSeconds }) => leadSeconds === 30);
const carefulLead = careful.leads.find(({ leadSeconds }) => leadSeconds === waits.recommendedLead);
const whole = Math.round;

const COMPARISON = [
  ['Turns signals green for an ambulance', 'Yes, on real junctions', 'Only in simulation'],
  ['Shows where free ambulances should wait', 'Not described in the case study below', 'Yes, for each hour and day type'],
  ['Compares settings before anyone uses them', 'Not described for ambulances in the case study', 'Yes, with the same patients every time'],
  ['Reports what other drivers lose', 'Not described in the case study below', 'Yes, with assumed traffic'],
];

const PILOT = [
  ['Watch first', 'Read a live GPS feed from the ambulances and only make suggestions. Nobody follows them yet, and we compare them with what really happened.'],
  ['Use real data', 'Replace our assumptions with past call times and places, vehicle counts at signals, real signal timings, and spots where ambulances may legally park.'],
  ['Connect through the city', 'Send requests to the existing signal controllers, which keep their own yellow, all-red and minimum green. GoldenHour never switches a light itself.'],
  ['Fail safely', 'If a GPS position is old or jumps, the request ends and the signal returns to its normal cycle.'],
  ['Police decide', 'Traffic police can cancel any request at once, by hand, and every request is logged with its reason.'],
];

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
            <h1>Ambulances lose time before the first red light</h1>
            <p className="hero-answer">
              Everyone builds green corridors. We measured both, and <strong>where ambulances wait matters more</strong>.
            </p>
            <p>
              Better waiting spots and green lights together make the average trip{' '}
              <strong>{whole(savedComparedWithCurrent.both.total.meanSaved)} seconds shorter</strong>: {whole(cases.current.total.mean)}{' '}
              seconds become {whole(cases.both.total.mean)}, for {testPatients} simulated patients in Indiranagar, Bengaluru.
            </p>
            <p><a className="button primary" href="#/demo">Try the live demo</a></p>
            <p className="muted">
              The map replays one recorded trip twice, with normal signals and with green lights. It saved{' '}
              {race.savedSeconds} seconds, close to the average of {summary.races} such races.
            </p>
          </div>
          <HomeReplay />
        </section>

        <section className="home-section">
          <h2>Better waiting spots beat green lights</h2>
          <p className="lead">
            The same {testPatients} patients, four times. The spots were chosen with other patients, so they are not tuned to this test.
          </p>
          <FourCases />
          <p className="muted note">
            Our starting spots were picked at random and are worse than average. Compared with the average of {randomLayouts}{' '}
            random layouts, both together save {whole(savedComparedWithRandom.both.total.meanSaved)} seconds. Not everyone gains:{' '}
            {savedComparedWithCurrent.both.total.slower} of {testPatients} trips got slower. In a separate test of green lights
            alone, {summary.same} of {summary.races} races saved nothing, because they met no red light.
          </p>
        </section>

        <section className="home-section">
          <h2>{lead.leadSeconds} seconds of warning is enough</h2>
          <p className="lead">
            Turning a light green {lead.leadSeconds} seconds before the ambulance arrives saves almost as much as 30 seconds
            before: {lead.saved.mean.toFixed(1)} against {longLead.saved.mean.toFixed(1)} seconds. All other drivers together then wait{' '}
            {whole(lead.extraDelay.mean)} seconds longer per trip instead of {whole(longLead.extraDelay.mean)}. Compared with a
            crew that passes red lights carefully, green lights save only {whole(carefulLead.saved.mean)} seconds.
          </p>
        </section>

        <section className="home-section">
          <h2>How this differs from existing systems</h2>
          <p className="lead">
            Bengaluru already has signal priority for ambulances. Its adaptive signals (B-ATCS) are linked to ePath, a part of
            the traffic police platform ASTraM. GoldenHour does not replace that. It is the planning and testing layer before
            it: it shows where ambulances should wait and which settings to use, before a city changes real signals.
          </p>
          <div className="table-scroll">
            <table className="comparison">
              <thead><tr><th scope="col">What it does</th><th scope="col">B-ATCS with ePath</th><th scope="col">GoldenHour</th></tr></thead>
              <tbody>{COMPARISON.map(([what, city, ours]) => <tr key={what}><th scope="row">{what}</th><td>{city}</td><td>{ours}</td></tr>)}</tbody>
            </table>
          </div>
          <p className="muted note">
            Sources:{' '}
            <a href="https://www.deccanherald.com/amp/story/opinion/how-bengaluru-rewired-its-traffic-signals-to-beat-gridlock-3832080">Deccan Herald on B-ATCS and ePath</a>,{' '}
            <a href="https://indianinfrastructure.com/2026/04/06/smart-mobility-a-case-study-of-the-bengaluru-adaptive-traffic-control-system/">case study of B-ATCS, April 2026</a>.
            The city may do more than the case study describes.
          </p>
        </section>

        <section className="home-section">
          <h2>Path to a real pilot</h2>
          <p className="lead">None of this exists yet. These are the steps we would take with the city. The last two must work before the first real signal changes.</p>
          <ol className="pilot">
            {PILOT.map(([name, text]) => <li key={name}><strong>{name}</strong><span>{text}</span></li>)}
          </ol>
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
            signal timings are simulated. Every place is equally likely to need help, because we have no real call data. In the
            comparison above the ambulance waits at every red light, and other vehicles are not included. Nothing here is
            evidence of time saved on real roads.
          </p>
        </section>
      </main>

      <footer className="home-foot muted">
        Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL
      </footer>
    </div>
  );
}
