import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Results from '../components/home/Results.jsx';
import ScenarioPlayer from '../components/home/ScenarioPlayer.jsx';

/** What the experiments measured, with their limits, and one patient to watch. */
export default function ResultsPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="results">
      <PageHead title="Results">Better waiting spots save more time than green lights, and both together save the most.</PageHead>
      <section className="band band-blue" id="numbers"><Results /></section>

      <section className="band band-light" id="action">
        <header className="band-head" data-reveal>
          <h2>One patient, four ways</h2>
          <p>Choose a scenario and watch the trip.</p>
        </header>
        <div data-reveal><ScenarioPlayer /></div>
      </section>
    </HomeFrame>
  );
}
