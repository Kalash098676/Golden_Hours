import { COMPARISON, FAQ, FEATURES, FUTURE, PILOT, TECHNOLOGY, USES } from '../components/home/content.js';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Icon from '../components/home/Icon.jsx';
import Scene from '../components/home/Scenes.jsx';

/** Questions first, and the details for those who open them. */
export default function AboutPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="about">
      <PageHead title="About GoldenHour">A computer simulation of ambulances in Indiranagar, Bengaluru. It does not control real traffic signals or send real ambulances.</PageHead>

      <section className="band band-light" id="faq">
        <h2>Questions people ask</h2>
        <div className="faq">
          {FAQ.map(([question, answer], i) => <details key={question} name="faq" open={i === 0}><summary>{question}</summary><p>{answer}</p></details>)}
        </div>
      </section>

      <section className="band band-white" id="details">
        <h2>More details</h2>
        <div className="faq">
          <details id="differs">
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
          <details id="pilot">
            <summary>How would a safe trial with a city look?</summary>
            <ol className="pilot">{PILOT.map(([name, text]) => <li key={name}><strong>{name}.</strong> {text}</li>)}</ol>
          </details>
          <details id="features">
            <summary>Pictures of the working app</summary>
            <div className="gallery">
              {FEATURES.map(([name, width, height, title, text, alt]) => (
                <figure key={name} className={`shot-${name}`}>
                  <div><img src={`/features/${name}.webp`} alt={alt} width={width} height={height} loading="lazy" /></div>
                  <figcaption><strong>{title}</strong>{text}</figcaption>
                </figure>
              ))}
            </div>
          </details>
          <details id="technology">
            <summary>The technology behind it</summary>
            <ul className="technology">
              {TECHNOLOGY.map(([name, job, text, icon, tone]) => (
                <li key={name} className={`tone-${tone}`}>
                  <span className="icon-tile"><Icon name={icon} /></span><h3>{name}</h3><strong>{job}</strong><p>{text}</p>
                </li>
              ))}
            </ul>
          </details>
          <details id="uses">
            <summary>Where this could help</summary>
            <ul className="uses">
              {USES.map(([scene, title, text, today]) => (
                <li key={scene}><Scene name={scene} /><div><h3>{title}</h3><p>{text}</p><p className="today"><strong>Today:</strong> {today}</p></div></li>
              ))}
            </ul>
          </details>
          <details id="future">
            <summary>Ideas for later, none of them built yet</summary>
            <ul className="future">
              {FUTURE.map(([icon, title, text]) => <li key={title}><Icon name={icon} /><h3>{title}</h3><p>{text}</p></li>)}
            </ul>
          </details>
        </div>
      </section>
    </HomeFrame>
  );
}
