import { lazy, Suspense } from 'react';
import About from '../components/home/About.jsx';
import Architecture from '../components/home/Architecture.jsx';
import { IDEAS, NEXT_PAGES, REASONS, ROLES, SIGNAL_HELP, STAGES, STEPS } from '../components/home/content.js';
import DayNumbers from '../components/home/DayNumbers.jsx';
import HomeFrame, { linkToPart } from '../components/home/HomeFrame.jsx';
import Icon from '../components/Icon.jsx';
import Scene from '../components/home/Scenes.jsx';
import { SEVERITIES } from '../labels.js';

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
          <p className="hero-lead">GoldenHour shows where ambulances should wait, which one to send and which way to drive, so that help can reach people sooner.</p>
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
        <ol className="four">
          {STEPS.map(([scene, title, text], i) => (
            <li key={title} data-reveal style={{ '--turn': i }}><Scene name={scene} /><h3><span aria-hidden="true">{i + 1}</span>{title}</h3><p>{text}</p></li>
          ))}
        </ol>
      </section>

      <section className="band band-white" id="ideas">
        <header className="band-head" data-reveal><h2>Three decisions that save time</h2></header>
        <ul className="ideas">
          {IDEAS.map(([icon, title, text], i) => (
            <li key={title} data-reveal style={{ '--turn': i }}>
              <Icon name={icon} /><h3>{title}</h3><p>{text}</p>
              {icon === 'signal' && <dl>{Object.entries(SIGNAL_HELP).map(([level, help]) => <div key={level}><dt className={`severity severity-${level}`}>{SEVERITIES[level]}</dt><dd>{help}</dd></div>)}</dl>}
            </li>
          ))}
        </ul>
      </section>

      <section className="band band-light" id="try">
        <header className="band-head" data-reveal>
          <h2>Try it with your own emergency</h2>
          <p>Place a patient, choose the traffic, and watch two ways of helping race each other. No login needed.</p>
        </header>
        <Suspense fallback={<div className="trial-wait skeleton" />}><Trial /></Suspense>
      </section>

      <section className="band band-white" id="proof">
        <header className="band-head" data-reveal>
          <h2>What the simulation measured</h2>
          <p>Whole days with many patients at once, compared with simpler ways of working.</p>
        </header>
        <DayNumbers />
      </section>

      <section className="band band-light" id="roles">
        <header className="band-head" data-reveal><h2>Who it helps</h2></header>
        <ul className="roles">
          {ROLES.map(([icon, title, text], i) => <li key={title} data-reveal style={{ '--turn': i }}><Icon name={icon} /><h3>{title}</h3><p>{text}</p></li>)}
        </ul>
      </section>

      <section className="band band-white" id="stage">
        <header className="band-head" data-reveal><h2>What is real, and what is not yet</h2></header>
        <ul className="stages">
          {STAGES.map(([name, tone, points], i) => (
            <li key={name} data-reveal style={{ '--turn': i }}><h3 className={`badge ${tone}`}>{name}</h3><ul>{points.map((point) => <li key={point}>{point}</li>)}</ul></li>
          ))}
        </ul>
      </section>

      <section className="band band-light" id="system">
        <header className="band-head" data-reveal><h2>What is inside</h2></header>
        <Architecture />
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
        <h2>Run the whole city yourself</h2>
        <a className="cta cta-main" href="#/demo">Explore Live Simulation</a>
      </section>

      <About />
    </HomeFrame>
  );
}
