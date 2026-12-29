import { FAQ, PROBLEMS } from '../components/home/content.js';
import FlowChart from '../components/home/FlowChart.jsx';
import HeroMap from '../components/home/HeroMap.jsx';
import HomeFrame, { linkTo } from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import PositionMap from '../components/home/PositionMap.jsx';
import Results from '../components/home/Results.jsx';
import ScenarioPlayer from '../components/home/ScenarioPlayer.jsx';
import { Junction } from '../components/home/Scenes.jsx';
import cost from '../data/cost.json';
import placement from '../data/placement.json';

const whole = Math.round;
const { current, placementOnly } = placement.cases;
const { recommendedLead } = cost.driving.waits;
const saved = (name) => whole(placement.savedComparedWithCurrent[name].total.meanSaved);
const jump = (id) => linkTo('home', id);

/** @param {string} [section]  part of the page to show, from an address such as #/home/results */
export default function HomePage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="home">
      <section className="hero">
        <HeroMap />
        <div className="hero-text">
          <h1><span>Where ambulances wait</span> matters more than green lights.</h1>
          <p className="hero-lead">In our simulation of Indiranagar, better waiting spots saved {saved('placementOnly')} seconds per trip. Green lights saved {saved('corridorOnly')}. Both together saved {saved('both')}.</p>
          <p className="hero-actions">
            <a className="cta" href="#/demo">Start the simulation</a>
            <a className="cta cta-glass" {...jump('solution')}>See the idea</a>
          </p>
          <p className="hero-note">One simulated patient, with both ideas. No real signals or ambulances are controlled.</p>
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

      <section className="band band-white" id="how">
        <header className="band-head" data-reveal>
          <h2>How It Works for You</h2>
          <p>Choose who you are and follow the arrows.</p>
        </header>
        <div data-reveal><FlowChart /></div>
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

      <section className="band band-light faq-band" id="faq">
        <header className="band-head" data-reveal><h2>Questions people ask</h2><p>Short answers without technical words.</p></header>
        <div className="faq">
          {FAQ.map(([question, answer], i) => <details key={question} name="faq" open={i === 0}><summary>{question}</summary><p>{answer}</p></details>)}
        </div>
      </section>

      <section className="closing">
        <div className="closing-road" aria-hidden="true"><b className="mini-ambulance" /></div>
        <h2>Move the ambulances yourself</h2>
        <p>Watch a short story, or add your own emergencies and traffic jams. It runs in your browser, without a login.</p>
        <a className="cta cta-light" href="#/demo">Experience Live Simulation</a>
        <p className="closing-more">Do you run a hospital? <a href="#/register">Add it to the simulation</a>, or <a href="#/about">read more about the project</a>.</p>
      </section>
    </HomeFrame>
  );
}
