import DayResult from '../components/DayResult.jsx';
import HomeFrame, { PageHead } from '../components/home/HomeFrame.jsx';
import Results from '../components/home/Results.jsx';
import ScenarioPlayer from '../components/home/ScenarioPlayer.jsx';
import days from '../data/days.json';
import planner from '../data/planner.json';
import { METHODS, PLANNERS } from '../dayStudy.js';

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
        <DayResult study={days} names={METHODS} best="both" />
      </section>

      <section className="band band-light" id="planner">
        <header className="band-head" data-reveal>
          <h2>Knowing where calls come from</h2>
          <p>In this simulation some areas need help more often, depending on the time of day. A planner that learned this from earlier simulated calls reaches patients in 105 seconds on a normal day, instead of 126.</p>
          <p>Moving ambulances all day is a little faster still, but needs twice the driving. In a sudden surge the gain of the learned spots is not certain.</p>
        </header>
        <DayResult study={planner} names={PLANNERS} best={planner.chosen} />
      </section>

      <section className="band band-white" id="action">
        <header className="band-head" data-reveal>
          <h2>One patient, four ways</h2>
          <p>Choose a scenario and watch the trip.</p>
        </header>
        <div data-reveal><ScenarioPlayer /></div>
      </section>
    </HomeFrame>
  );
}
