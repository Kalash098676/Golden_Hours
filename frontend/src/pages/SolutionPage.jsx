import { PHOTOS, PROBLEMS } from '../components/home/content.js';
import FlowChart from '../components/home/FlowChart.jsx';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import Journey from '../components/home/Journey.jsx';
import PositionMap from '../components/home/PositionMap.jsx';
import { Junction } from '../components/home/Scenes.jsx';
import Severity from '../components/home/Severity.jsx';
import cost from '../data/cost.json';
import placement from '../data/placement.json';

const whole = Math.round;
const { current, placementOnly } = placement.cases;
const { recommendedLead } = cost.driving.waits;

/** What slows ambulances down, and the two ideas against it. */
export default function SolutionPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="solution">
      <PageHead title="Solution">Let ambulances wait in better places, and let lights turn green for the patients who need it most.</PageHead>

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

      <section className="band band-white" id="severity">
        <header className="band-head" data-reveal><h2>Each patient gets only as much priority as they need.</h2></header>
        <Severity />
      </section>

      <section className="band band-light" id="journey">
        <header className="band-head" data-reveal><h2>One patient, from the first call to the hospital</h2></header>
        <Journey />
      </section>

      <section className="band band-white" id="users">
        <header className="band-head" data-reveal>
          <h2>What each person does</h2>
          <p>Choose who you are and follow the arrows.</p>
        </header>
        <div data-reveal><FlowChart /></div>
      </section>

      <p className="photo-credits">
        Photos, cropped and resized:{' '}
        {PHOTOS.map(([name, link, author, licence, licenceLink], i) => <span key={name}>{i > 0 && '; '}<a href={link}>{name}</a> by {author}, <a href={licenceLink}>{licence}</a></span>)}.
      </p>
    </HomeFrame>
  );
}
