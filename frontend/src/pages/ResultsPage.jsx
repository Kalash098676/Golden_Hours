import DayResult from '../components/DayResult.jsx';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Results from '../components/home/Results.jsx';
import ScenarioPlayer from '../components/home/ScenarioPlayer.jsx';

/** What the experiments measured, with their limits, and one patient to watch. */
export default function ResultsPage({ user, section }) {
  return (
    <HomeFrame user={user} section={section} area="results">
      <PageHead title="Results">Better waiting spots save more time than green lights, and both together save the most.</PageHead>
      <section className="band band-blue" id="numbers"><Results /></section>

      <section className="band band-white" id="days">
        <header className="band-head" data-reveal>
          <h2>Whole days, with many patients</h2>
          <p>Here an ambulance can be busy when the next patient calls. Choose a kind of day and compare six ways to run the same ambulances.</p>
          <p>Planned spots shorten the average response on every kind of day. In a sudden surge the slowest 10% stay about as slow, because there are too few ambulances.</p>
        </header>
        <DayResult />
      </section>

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
