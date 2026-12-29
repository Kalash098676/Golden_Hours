import {
  COMPARISON, FEATURES, FUTURE, PILOT, STEPS, TECHNOLOGY, USES,
} from '../components/home/content.js';
import HomeFrame from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import Scene from '../components/home/Scenes.jsx';

/** Everything that the home page does not need: details, technology and plans. */
export default function AboutPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="about">
      <section className="about-head">
        <h1>About GoldenHour</h1>
        <p>How the simulation works, what it is built with, and what could come next.</p>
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
    </HomeFrame>
  );
}
