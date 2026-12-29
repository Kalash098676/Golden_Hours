import { useEffect } from 'react';
import FourCases from '../components/FourCases.jsx';
import HomeReplay from '../components/HomeReplay.jsx';
import Logo from '../components/Logo.jsx';
import cost from '../data/cost.json';
import experiment from '../data/experiment.json';
import placement from '../data/placement.json';
import { race } from '../data/replay.json';

const { summary } = experiment;
const { cases, savedComparedWithCurrent, savedComparedWithRandom, testPatients, randomLayouts } = placement;
const { waits, careful } = cost.driving;
const lead = waits.leads.find(({ leadSeconds }) => leadSeconds === waits.recommendedLead);
const longLead = waits.leads.find(({ leadSeconds }) => leadSeconds === 30);
const carefulLead = careful.leads.find(({ leadSeconds }) => leadSeconds === waits.recommendedLead);
const whole = Math.round;

const SECTIONS = [['features', 'Features'], ['results', 'Results'], ['how', 'How it works'], ['pilot', 'Pilot plan']];

const FIGURES = [
  [`${whole(savedComparedWithCurrent.both.total.meanSaved)} s`, 'saved per trip with better waiting spots and green lights together'],
  [`${whole(savedComparedWithCurrent.placementOnly.total.meanSaved)} s`, 'saved by better waiting spots on their own'],
  [`${whole(savedComparedWithCurrent.corridorOnly.total.meanSaved)} s`, 'saved by green lights on their own'],
  [`${lead.leadSeconds} s`, 'of warning is enough for a light to turn green in time'],
];

const MORE = [
  ['Analytics', 'Response times, trips and experiment results in charts, each with a table.'],
  ['Traffic by hour', 'A trained model predicts how slow each road is, for weekdays and weekends.'],
  ['Route comparison', 'Pick two points and compare Dijkstra with A* on the same roads.'],
  ['Three roles', 'Admins, dispatchers and drivers each see only what they need.'],
];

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

/** A screenshot of the real app. Its size is fixed, so the page does not jump while it loads. */
function Shot({ name, alt, width, height }) {
  return <img className="shot" src={`/features/${name}.webp`} alt={alt} width={width} height={height} loading="lazy" />;
}

/** @param {string} [section]  part of the page to show, from an address such as #/home/results */
export default function HomePage({ user, section }) {
  useEffect(() => {
    if (section) document.getElementById(section)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [section]);

  // A second click on the same link does not change the address, so scroll here too.
  const links = SECTIONS.map(([id, name]) => (
    <a key={id} href={`#/home/${id}`} onClick={() => document.getElementById(id)?.scrollIntoView()}>{name}</a>
  ));
  const account = <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>;

  return (
    <div className="home">
      <header className="home-bar">
        <Logo />
        <nav className="home-links" aria-label="Sections">{links}</nav>
        <nav className="home-actions" aria-label="Site">
          {account}
          <a className="button primary" href="#/demo">Try the demo</a>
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
            <p className="hero-actions">
              <a className="button primary" href="#/demo">Try the live demo</a>
              <a className="button" href="#/home/features" onClick={() => document.getElementById('features').scrollIntoView()}>View features</a>
            </p>
            <p className="muted">
              The map replays one recorded trip twice, with normal signals and with green lights. It saved{' '}
              {race.savedSeconds} seconds, close to the average of {summary.races} such races.
            </p>
          </div>
          <HomeReplay />
        </section>

        <section className="figures" aria-label="Key results">
          <dl>{FIGURES.map(([value, text]) => <div key={text}><dt>{value}</dt><dd>{text}</dd></div>)}</dl>
          <p className="muted">Averages of {testPatients} simulated trips, not measurements from real ambulances.</p>
        </section>

        <section className="home-section" id="features">
          <h2>Features</h2>
          <p className="lead">The pictures below come from the working app. The map, the planner and the story run in the public demo, without a login.</p>

          <article className="feature">
            <Shot name="coverage" width="1180" height="720" alt="Coverage map: roads coloured by the drive from the closest ambulance, with six planned waiting spots" />
            <div>
              <h3>See which streets are too far away</h3>
              <p>The coverage map colours every road by the drive from the closest free ambulance. Switch between the spots they use now and the planned ones to see the gaps close.</p>
              <p>When some ambulances are busy, it suggests moving a free one. The dispatcher decides.</p>
            </div>
          </article>

          <div className="feature-pair">
            <article>
              <Shot name="signals" width="808" height="677" alt="Two ambulances approach the same junction, and the caption explains which one goes first" />
              <h3>Turn lights green, and settle conflicts</h3>
              <p>Lights change shortly before the ambulance arrives, always through yellow and all-red. If two ambulances need the same junction, the more urgent patient goes first and the reason is shown.</p>
            </article>
            <article>
              <Shot name="reroute" width="808" height="677" alt="An ambulance takes a new route around a traffic jam" />
              <h3>Drive around a traffic jam</h3>
              <p>If a road slows down during a trip, the route is worked out again. The ambulance turns off only when that clearly saves time, so it does not keep changing its mind.</p>
            </article>
          </div>

          <article className="feature feature-wide">
            <div>
              <h3>Race the same trip twice</h3>
              <p>One side has normal signals, the other a green corridor. Ambulance, hospital, traffic and starting lights are identical, so only the green lights explain the difference.</p>
            </div>
            <Shot name="race" width="1148" height="510" alt="Two maps side by side: with normal signals the ambulance has waited 16 seconds at red, with the green corridor it has not waited" />
          </article>

          <article className="feature feature-phones">
            <Shot name="driver" width="390" height="780" alt="Driver page in Kannada on a phone, with the route and the current job" />
            <Shot name="phone" width="390" height="780" alt="Page that asks a phone owner to share their movement" />
            <div>
              <h3>Made for the people in the vehicle</h3>
              <p>Drivers see only their own route and job, in English, Hindi or Kannada.</p>
              <p>A real phone can join the live map through a link. It asks first. Unless the owner chooses otherwise, it sends how it moves and not where it is. Nothing is saved.</p>
            </div>
          </article>

          <dl className="more">{MORE.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
        </section>

        <section className="home-section tinted" id="results">
          <h2>Better waiting spots beat green lights</h2>
          <p className="lead">
            The same {testPatients} patients, four times. The spots were chosen with other patients, so they are not tuned to this test.
          </p>
          <div className="split">
            <div>
              <FourCases />
              <p className="muted note">
                Our starting spots were picked at random and are worse than average. Compared with the average of {randomLayouts}{' '}
                random layouts, both together save {whole(savedComparedWithRandom.both.total.meanSaved)} seconds. Not everyone gains:{' '}
                {savedComparedWithCurrent.both.total.slower} of {testPatients} trips got slower. In a separate test of green lights
                alone, {summary.same} of {summary.races} races saved nothing, because they met no red light.
              </p>
            </div>
            <div>
              <h3>{lead.leadSeconds} seconds of warning is enough</h3>
              <p className="lead">
                Turning a light green {lead.leadSeconds} seconds before the ambulance arrives saves almost as much as 30 seconds
                before: {lead.saved.mean.toFixed(1)} against {longLead.saved.mean.toFixed(1)} seconds. All other drivers together then wait{' '}
                {whole(lead.extraDelay.mean)} seconds longer per trip instead of {whole(longLead.extraDelay.mean)}. Compared with a
                crew that passes red lights carefully, green lights save only {whole(carefulLead.saved.mean)} seconds.
              </p>
            </div>
          </div>
        </section>

        <section className="home-section" id="how">
          <h2>How it works</h2>
          <dl className="parts">
            {PARTS.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
          </dl>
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

        <section className="home-section tinted" id="pilot">
          <h2>Path to a real pilot</h2>
          <p className="lead">None of this exists yet. These are the steps we would take with the city. The last two must work before the first real signal changes.</p>
          <ol className="pilot">
            {PILOT.map(([name, text]) => <li key={name}><strong>{name}</strong><span>{text}</span></li>)}
          </ol>
        </section>

        <section className="home-section split">
          <h2>What this does not prove</h2>
          <p className="lead">
            Roads, signal locations and hospital names come from OpenStreetMap. Traffic, ambulances, patients, beds and
            signal timings are simulated. Every place is equally likely to need help, because we have no real call data. In the
            comparison above the ambulance waits at every red light, and other vehicles are not included. Nothing here is
            evidence of time saved on real roads.
          </p>
        </section>

        <section className="closing">
          <h2>Move the ambulances yourself</h2>
          <p>Watch a 60-second story, or add your own emergencies and traffic jams. It runs in your browser.</p>
          <a className="button primary" href="#/demo">Try the live demo</a>
        </section>
      </main>

      <footer className="home-foot">
        <div className="foot-about">
          <Logo />
          <p>A planning and testing tool for ambulances: where they should wait, and when lights should turn green. Built for Indiranagar, Bengaluru.</p>
        </div>
        <nav aria-label="Sections, at the end of the page"><h2>On this page</h2>{links}</nav>
        <nav aria-label="Simulator"><h2>Simulator</h2><a href="#/demo">Live demo</a>{account}</nav>
        <div>
          <h2>Data</h2>
          <p>Roads, signals and hospital names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL. Everything else is simulated.</p>
        </div>
        <p className="foot-end">© 2026 GoldenHour. This is a simulation and not an emergency service. In an emergency in India, call 112 or 108.</p>
      </footer>
    </div>
  );
}
