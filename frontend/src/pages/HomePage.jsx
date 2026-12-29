import { useEffect, useRef, useState } from 'react';
import {
  COMPARISON, FAQ, FEATURES, FUTURE, PHOTOS, PILOT, PROBLEMS, SECTIONS, STEPS, TECHNOLOGY, USES,
} from '../components/home/content.js';
import { CASES } from '../components/home/cases.js';
import { useReveal, wantsLessMotion } from '../components/home/hooks.js';
import Icon from '../components/home/Icon.jsx';
import IsoCity from '../components/home/IsoCity.jsx';
import PositionMap from '../components/home/PositionMap.jsx';
import Results from '../components/home/Results.jsx';
import ScenarioPlayer from '../components/home/ScenarioPlayer.jsx';
import Scene, { Junction } from '../components/home/Scenes.jsx';
import Logo from '../components/Logo.jsx';
import cost from '../data/cost.json';
import placement from '../data/placement.json';
import '../styles/home.css';

const whole = Math.round;
const both = CASES.at(-1);
const { current, placementOnly } = placement.cases;
const { recommendedLead } = cost.driving.waits;

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: wantsLessMotion() ? 'auto' : 'smooth' });

/** @param {string} [section]  part of the page to show, from an address such as #/home/results */
export default function HomePage({ user, section }) {
  const page = useRef(null);
  const shown = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useReveal(page);

  useEffect(() => {
    if (section && shown.current) scrollTo(section);
    else if (section) document.getElementById(section)?.scrollIntoView();
    else window.scrollTo(0, 0);
    shown.current = true;
  }, [section]);

  // A second click on the same link does not change the address, so scroll here too.
  const jump = (id) => ({ href: `#/home/${id}`, onClick: () => { setMenuOpen(false); scrollTo(id); } });
  const links = SECTIONS.map(([id, name]) => <a key={id} {...jump(id)}>{name}</a>);
  const account = <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>;

  return (
    <div className="home" ref={page}>
      <header className="home-bar">
        <Logo />
        <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="home-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? 'Close' : 'Menu'}</button>
        <nav id="home-menu" className={menuOpen ? 'home-menu open' : 'home-menu'} aria-label="Main">
          {links}
          {account}
          <a className="cta" href="#/demo">Live simulation</a>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-text">
            <h1>Every Second Matters. <span>Every Route Can Be Smarter.</span></h1>
            <p className="hero-lead">An intelligent emergency-response simulation exploring how smarter ambulance positioning and coordinated traffic signals can help reduce emergency travel time.</p>
            <p className="hero-actions">
              <a className="cta" {...jump('how')}>Explore How It Works</a>
              <a className="cta cta-glass" href="#/demo">Experience Live Simulation</a>
            </p>
            <p className="hero-note">A simulation on the real streets of Indiranagar, Bengaluru. It does not control real signals or ambulances.</p>
          </div>
          <div className="hero-picture">
            <IsoCity />
            <p className="float-card card-saved"><strong>{whole(both.saved)} s</strong>shorter average trip in our simulation</p>
            <p className="float-card card-light"><i />Green {recommendedLead} s before arrival</p>
            <p className="float-card card-spots"><strong>{placement.plannedSpots.length}</strong>planned waiting spots</p>
          </div>
        </section>

        <section className="band band-light" id="problem">
          <header className="band-head" data-reveal>
            <h2>Why Every Second Matters</h2>
            <p>In a serious emergency, help has to arrive quickly. Three everyday things slow an ambulance down.</p>
          </header>
          <div className="problems">
            {PROBLEMS.map(({ photo, icon, tone, title, text, alt }, i) => (
              <article key={photo} className={`problem tone-${tone}`} data-reveal style={{ '--turn': i }}>
                <div className="problem-photo"><img src={`/photos/${photo}.webp`} alt={alt} width="960" height="640" loading="lazy" /></div>
                <div className="problem-text"><span className="icon-tile"><Icon name={icon} /></span><h3>{title}</h3><p>{text}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section className="band band-white" id="solution">
          <div className="solution">
            <div className="solution-text" data-reveal>
              <p className="tag tag-blue">Solution 1: Intelligent ambulance positioning</p>
              <h2>Position Smarter. Respond Faster.</h2>
              <p>Between calls, every ambulance has to wait somewhere. GoldenHour tests thousands of possible drives and finds six spots that cover the area well.</p>
              <p>Switch between the two buttons and watch the same six ambulances move.</p>
              <dl className="compare">
                <div><dt>Random spots</dt><dd className="bad">{whole(current.response.mean)} s</dd></div>
                <div><dt>Planned spots</dt><dd className="good">{whole(placementOnly.response.mean)} s</dd></div>
              </dl>
              <p className="small">Average time to reach the patient, for {placement.testPatients} simulated patients with normal signals.</p>
            </div>
            <div data-reveal><PositionMap /></div>
          </div>
        </section>

        <section className="band band-mint" id="corridor">
          <header className="band-head" data-reveal>
            <p className="tag tag-green">Solution 2: Smart green corridor</p>
            <h2>Clear the Way. Save Valuable Time.</h2>
            <p>The system knows when the ambulance will reach each junction. It asks the light to turn green about {recommendedLead} seconds earlier, so the road is clear when it arrives.</p>
          </header>
          <div className="junctions">
            <figure data-reveal><Junction /><figcaption><strong>Normal signals</strong>The light follows its fixed rhythm. The ambulance stops and waits.</figcaption></figure>
            <figure data-reveal style={{ '--turn': 1 }}><Junction clear /><figcaption><strong>Green corridor</strong>The light is already green. The ambulance drives straight through.</figcaption></figure>
          </div>
          <p className="small centred">Drawings to explain the idea. Other drivers still get yellow and a short all-red pause first, so nobody is surprised.</p>
        </section>

        <section className="band band-navy" id="how">
          <header className="band-head" data-reveal>
            <h2>How GoldenHour Works</h2>
            <p>From the call to the hospital in seven steps.</p>
          </header>
          <ol className="flow">
            {STEPS.map(([scene, title, text], i) => (
              <li key={scene} data-reveal style={{ '--turn': i }}>
                <Scene name={scene} />
                <span className="step-number">{i + 1}</span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </li>
            ))}
          </ol>
        </section>

        <section className="band band-light" id="action">
          <header className="band-head" data-reveal>
            <h2>See GoldenHour in Action</h2>
            <p>One emergency, four ways to handle it. Choose a scenario and watch the trip.</p>
          </header>
          <div data-reveal><ScenarioPlayer /></div>
        </section>

        <section className="band band-blue" id="results">
          <header className="band-head" data-reveal>
            <h2>Smarter Decisions. Better Simulation Results.</h2>
            <p>Better waiting spots save more time than green lights, and both together save the most.</p>
          </header>
          <Results />
        </section>

        <section className="band band-white" id="features">
          <header className="band-head" data-reveal>
            <h2>Inside the simulator</h2>
            <p>These pictures come from the working app.</p>
          </header>
          <div className="gallery">
            {FEATURES.map(([name, width, height, title, text, alt]) => (
              <figure key={name} className={`shot-${name}`} data-reveal>
                <div><img src={`/features/${name}.webp`} alt={alt} width={width} height={height} loading="lazy" /></div>
                <figcaption><strong>{title}</strong>{text}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="band band-light" id="technology">
          <header className="band-head" data-reveal>
            <h2>The technology behind it</h2>
            <p>For curious readers. You do not need this part to understand the idea.</p>
          </header>
          <ul className="technology">
            {TECHNOLOGY.map(([name, job, text, icon, tone], i) => (
              <li key={name} className={`tone-${tone}`} data-reveal style={{ '--turn': i % 4 }}>
                <span className="icon-tile"><Icon name={icon} /></span><h3>{name}</h3><strong>{job}</strong><p>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="band band-amber" id="uses">
          <header className="band-head" data-reveal>
            <h2>Where this could help</h2>
            <p>Possible uses in the real world, and what the simulation can do today.</p>
          </header>
          <ul className="uses">
            {USES.map(([scene, title, text, today]) => (
              <li key={scene} data-reveal><Scene name={scene} /><div><h3>{title}</h3><p>{text}</p><p className="today"><strong>Today:</strong> {today}</p></div></li>
            ))}
          </ul>
        </section>

        <section className="band band-navy" id="future">
          <header className="band-head" data-reveal>
            <h2>From Simulation to Smarter Cities</h2>
            <p>GoldenHour uses simulated emergencies and traffic. It does not control real traffic signals or dispatch real ambulances. These are ideas for later, and none of them exists yet.</p>
          </header>
          <ul className="future">
            {FUTURE.map(([icon, title, text], i) => <li key={title} data-reveal style={{ '--turn': i % 3 }}><Icon name={icon} /><h3>{title}</h3><p>{text}</p></li>)}
          </ul>
          <div className="more">
            <details>
              <summary>How would a safe trial with a city look?</summary>
              <ol className="pilot">{PILOT.map(([name, text]) => <li key={name}><strong>{name}.</strong> {text}</li>)}</ol>
            </details>
            <details>
              <summary>How this differs from Bengaluru’s existing system</summary>
              <p>
                Bengaluru already has signal priority for ambulances. Its adaptive signals (B-ATCS) are linked to ePath, a part of the traffic
                police platform ASTraM. GoldenHour does not replace that. It is a planning and testing layer: it shows where ambulances
                should wait and which settings to use, before a city changes real signals.
              </p>
              <div className="table-scroll">
                <table className="comparison">
                  <thead><tr><th scope="col">What it does</th><th scope="col">B-ATCS with ePath</th><th scope="col">GoldenHour</th></tr></thead>
                  <tbody>{COMPARISON.map(([what, city, ours]) => <tr key={what}><th scope="row">{what}</th><td>{city}</td><td>{ours}</td></tr>)}</tbody>
                </table>
              </div>
              <p className="small">
                Sources: <a href="https://www.deccanherald.com/amp/story/opinion/how-bengaluru-rewired-its-traffic-signals-to-beat-gridlock-3832080">Deccan Herald on B-ATCS and ePath</a>,{' '}
                <a href="https://indianinfrastructure.com/2026/04/06/smart-mobility-a-case-study-of-the-bengaluru-adaptive-traffic-control-system/">case study of B-ATCS, April 2026</a>. The city may do more than the case study describes.
              </p>
            </details>
          </div>
        </section>

        <section className="band band-white" id="join">
          <div className="join" data-reveal>
            <div>
              <h2>Add your hospital</h2>
              <p>Register a hospital in Indiranagar with up to five ambulances. After an administrator approves it, they appear on the live map and your drivers can log in.</p>
            </div>
            <a className="cta" href="#/register">Register your hospital</a>
          </div>
        </section>

        <section className="band band-light faq-band" id="faq">
          <header className="band-head" data-reveal><h2>Questions people ask</h2><p>Short answers without technical words.</p></header>
          <div className="faq">
            {FAQ.map(([question, answer], i) => <details key={question} name="faq" open={i === 0}><summary>{question}</summary><p>{answer}</p></details>)}
          </div>
        </section>

        <section className="closing">
          <h2>Move the ambulances yourself</h2>
          <p>Watch a one-minute story, or add your own emergencies and traffic jams. It runs in your browser, without a login.</p>
          <a className="cta cta-light" href="#/demo">Experience Live Simulation</a>
        </section>
      </main>

      <footer className="home-foot">
        <div className="foot-about">
          <Logo />
          <p>A simulation that tests where ambulances should wait and when lights should turn green. Built for Indiranagar, Bengaluru.</p>
          <p>In a real emergency in India, call 112 or 108.</p>
        </div>
        <nav aria-label="Sections, at the end of the page"><h2>On this page</h2>{links}</nav>
        <nav aria-label="Project"><h2>Project</h2><a href="#/demo">Live simulation</a><a href="#/register">Register a hospital</a>{account}<a {...jump('technology')}>Technology</a><a {...jump('future')}>Future scope</a><a href="https://github.com/Kalash098676/Golden_Hours">Source code</a></nav>
        <div>
          <h2>Built with</h2>
          <p>React, Vite, Node.js, Express, MongoDB, WebSockets and Leaflet.</p>
          <p>Roads, signals and hospital names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL.</p>
        </div>
        <p className="foot-end">
          Photos, cropped and resized:{' '}
          {PHOTOS.map(([name, link, author, licence, licenceLink], i) => <span key={name}>{i > 0 && '; '}<a href={link}>{name}</a> by {author}, <a href={licenceLink}>{licence}</a></span>)}.
          <br />© 2026 GoldenHour. A simulation, not an emergency service.
        </p>
      </footer>
    </div>
  );
}
