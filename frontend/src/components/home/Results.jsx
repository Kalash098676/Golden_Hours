import cost from '../../data/cost.json';
import experiment from '../../data/experiment.json';
import placement from '../../data/placement.json';
import { CASES } from './cases.js';
import { useCount } from './hooks.js';

const { savedComparedWithCurrent, savedComparedWithRandom, testPatients, randomLayouts } = placement;
const { waits, careful } = cost.driving;
const at = (driving, seconds) => driving.leads.find(({ leadSeconds }) => leadSeconds === seconds);
const lead = at(waits, waits.recommendedLead);
const longLead = at(waits, 30);
const LONGEST = Math.max(...CASES.map(({ average }) => average));
const whole = Math.round;

function Count({ value }) {
  const [element, shown] = useCount(whole(value));
  return <><span ref={element} aria-hidden="true">{shown}</span><span className="sr-only">{whole(value)}</span></>;
}

export default function Results() {
  const best = CASES.at(-1);
  return (
    <>
      <div className="results">
        <div className="result-main" data-reveal>
          <p className="result-number"><Count value={best.saved} /><span>seconds</span></p>
          <p>shorter on average with both ideas together, compared with our random starting spots.</p>
          <p className="result-change"><span>{whole(CASES[0].average)} s</span> <span aria-hidden="true">→</span><span className="sr-only">becomes</span> <strong>{whole(best.average)} s</strong></p>
        </div>
        <div className="result-bars" data-reveal>
          <h3>Average time from the call to the hospital</h3>
          {CASES.map(({ key, name, detail, colour, average, saved }) => (
            <div className="result-row" key={key}>
              <p><strong>{name}</strong><span>{detail}</span></p>
              <div className="result-bar"><i style={{ '--full': `${(100 * average) / LONGEST}%`, background: colour }} /></div>
              <p className="result-value"><strong>{average.toFixed(1)} s</strong><span>{saved ? `saves ${whole(saved)} s` : 'starting point'}</span></p>
            </div>
          ))}
          <p className="small">The same {testPatients} simulated patients in every case. The planned spots were chosen with other patients.</p>
        </div>
      </div>
      <dl className="result-cards">
        <div data-reveal><dt><Count value={lead.leadSeconds} /> s</dt><dd>of warning is enough for a light to turn green. 30 seconds saves almost nothing more, but other drivers together wait {whole(longLead.extraDelay.mean)} seconds longer instead of {whole(lead.extraDelay.mean)}.</dd></div>
        <div data-reveal><dt><Count value={savedComparedWithRandom.both.total.meanSaved} /> s</dt><dd>is the fairer saving against the average of {randomLayouts} random layouts. Our own starting spots were worse than average.</dd></div>
        <div data-reveal><dt><Count value={savedComparedWithCurrent.both.total.slower} /></dt><dd>of {testPatients} trips got slower with both ideas, because an ambulance had moved away from those patients.</dd></div>
        <div data-reveal><dt><Count value={at(careful, waits.recommendedLead).saved.mean} /> s</dt><dd>is all that green lights save when the crew already crosses red lights carefully instead of waiting.</dd></div>
      </dl>
      <p className="honest" data-reveal>
        <strong>These are results of a simulation, not of real ambulances.</strong> Traffic, calls and signal timings are simulated, and every place is
        equally likely to need help. In the comparison above the ambulance waits at every red light. In a separate test of green
        lights alone, {experiment.summary.same} of {experiment.summary.races} trips saved nothing, because they met no red light.
      </p>
    </>
  );
}
