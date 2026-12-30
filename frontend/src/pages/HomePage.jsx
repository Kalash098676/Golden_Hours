import { lazy, Suspense } from 'react';
import About from '../components/home/About.jsx';
import Architecture from '../components/home/Architecture.jsx';
import { NEXT_PAGES, REASONS, STEPS } from '../components/home/content.js';
import DayNumbers from '../components/home/DayNumbers.jsx';
import HomeFrame, { linkToPart } from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import Scene from '../components/home/Scenes.jsx';

// Both draw all roads. They load after the text, so a slow phone shows the headline first.
const HeroMap = lazy(() => import('../components/home/HeroMap.jsx').catch(() => ({ default: () => null })));
const Trial = lazy(() => import('../components/home/Trial.jsx').catch(() => ({ default: TrialMissing })));
const TrialMissing = () => <p role="alert">The comparison could not load. Check your connection and reload the page.</p>;

/** @param {string} [section]  part to show first, such as "about" for #/home/about */
export default function HomePage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="home">
      <section className="hero">
        <Suspense fallback={<><div className="hero-map" /><div className="hero-live hero-wait" /></>}><HeroMap /></Suspense>
        <div className="hero-text">
          <h1>Every Second Matters. <span>Every Location Counts.</span></h1>
          <p className="hero-lead">An intelligent ambulance positioning and emergency response optimization platform designed to reduce response delays through predictive positioning, optimized routing and coordinated emergency management.</p>
          <p className="hero-actions">
            <a className="cta cta-main" href="#/demo">Explore Live Simulation</a>
            <a className="cta cta-glass" {...linkToPart('home', 'how')}>Understand How It Works</a>
          </p>
          <p className="hero-note">A simulation on the real roads of Indiranagar, Bengaluru. It is not connected to real ambulances or signals.</p>
        </div>
      </section>

      <section className="band band-white" id="why">
        <header className="band-head" data-reveal>
          <h2>Why help can arrive late</h2>
          <p>Much of the delay is decided before the first siren.</p>
        </header>
        <ul className="reasons">
          {REASONS.map(([icon, title, text], i) => <li key={title} data-reveal style={{ '--turn': i }}><Icon name={icon} /><h3>{title}</h3><p>{text}</p></li>)}
        </ul>
      </section>

      <section className="band band-light" id="how">
        <header className="band-head" data-reveal><h2>How it works</h2></header>
        <ol className="five">
          {STEPS.map(([scene, title, text], i) => (
            <li key={title} data-reveal style={{ '--turn': i }}><Scene name={scene} /><h3><span aria-hidden="true">{i + 1}</span>{title}</h3><p>{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="band band-white" id="try">
        <header className="band-head" data-reveal>
          <h2>Try it with your own emergency</h2>
          <p>Place a patient, choose the traffic, and watch two ways of helping race each other. No login needed.</p>
        </header>
        <Suspense fallback={<div className="trial-wait skeleton" />}><Trial /></Suspense>
      </section>

      <section className="band band-light" id="proof">
        <header className="band-head" data-reveal>
          <h2>What the simulation measured</h2>
          <p>Whole days with many patients at once, compared with simpler ways of working.</p>
        </header>
        <DayNumbers />
      </section>

      <section className="band band-white" id="system">
        <header className="band-head" data-reveal><h2>What is inside</h2></header>
        <Architecture />
      </section>

      <section className="band band-light" id="more">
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
        <h2>Run the whole city yourself</h2>
        <a className="cta cta-main" href="#/demo">Explore Live Simulation</a>
      </section>

      <About />
    </HomeFrame>
  );
}
