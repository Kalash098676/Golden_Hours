import About from '../components/home/About.jsx';
import { NEXT_PAGES } from '../components/home/content.js';
import HeroMap from '../components/home/HeroMap.jsx';
import HomeFrame, { linkToPart } from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import Journey from '../components/home/Journey.jsx';
import Severity from '../components/home/Severity.jsx';
import placement from '../data/placement.json';

const saved = (name) => Math.round(placement.savedComparedWithCurrent[name].total.meanSaved);

/** @param {string} [section]  part to show first, such as "about" for #/home/about */
export default function HomePage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="home">
      <section className="hero">
        <HeroMap />
        <div className="hero-text">
          <h1><span>Where ambulances wait</span> matters more than green lights.</h1>
          <p className="hero-lead">GoldenHour simulates ambulances on real Bengaluru roads: better waiting spots saved {saved('placementOnly')} seconds per trip, green lights {saved('corridorOnly')}, and both together {saved('both')}.</p>
          <p className="hero-actions">
            <a className="cta" href="#/demo">Start the simulation</a>
            <a className="cta cta-glass" {...linkToPart('home', 'how')}>See how it works</a>
          </p>
        </div>
      </section>

      <section className="band band-white" id="how">
        <header className="band-head"><h2>How it works</h2></header>
        <Journey />
      </section>

      <section className="band band-light" id="severity">
        <header className="band-head"><h2>Each patient gets only as much priority as they need.</h2></header>
        <Severity />
      </section>

      <section className="band band-white" id="more">
        <ul className="next-pages">
          {NEXT_PAGES.map(([page, icon, title, text], i) => (
            <li key={page} data-reveal style={{ '--turn': i }}>
              <a href={`#/${page}`}><Icon name={icon} /><h2>{title}</h2><p>{text}</p></a>
            </li>
          ))}
        </ul>
      </section>

      <section className="closing">
        <div className="closing-road" aria-hidden="true"><b className="mini-ambulance" /></div>
        <h2>Move the ambulances yourself</h2>
        <a className="cta cta-light" href="#/demo">Open the live simulation</a>
      </section>

      <About />
    </HomeFrame>
  );
}
