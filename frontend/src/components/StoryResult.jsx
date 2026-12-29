import { FIRST, SECOND } from '../../../backend/src/core/story.js';
import placement from '../data/placement.json';
import { formatDuration, formatSeconds } from '../labels.js';

const { cases, savedComparedWithCurrent, testPatients } = placement;
const ROWS = [
  { key: 'normal', name: 'Normal signals', average: cases.current },
  { key: 'corridor', name: 'Green corridor only', average: cases.corridorOnly },
  { key: 'planned', name: 'Corridor and planned spots', average: cases.both },
];

function Times({ caption, seconds }) {
  return (
    <table>
      <caption>{caption}</caption>
      <thead><tr><th scope="col">Call to hospital</th><th scope="col">Time</th><th scope="col">Saved</th></tr></thead>
      <tbody>
        {ROWS.map(({ key, name }, i) => (
          <tr key={key} className={key === 'planned' ? 'best' : undefined}>
            <th scope="row">{name}</th><td>{formatDuration(seconds[i])}</td><td>{i === 0 ? '' : `${Math.round(seconds[0] - seconds[i])} s`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The critical patient's three measured trips, and below them what is usual. */
export default function StoryResult({ result, onAgain, onExplore }) {
  const times = (id) => ROWS.map(({ key }) => result[key][id].totalSeconds);
  const [, corridor, planned] = times(FIRST);
  return (
    <div className="demo-card story-result">
      <h1>Planned waiting spots brought this patient in {formatSeconds(corridor - planned)} sooner than green lights alone</h1>
      <Times caption="This critical patient, measured in your browser" seconds={times(FIRST)} />
      <Times caption={`Average of ${testPatients} simulated patients`} seconds={ROWS.map(({ average }) => average.total.mean)} />
      <p className="muted">
        This story was arranged: every situation happens once, and the planned spots help this patient, far more than average.
        Most of the gain here comes from the jam: from the planned spot, the ambulance did not drive through it.
        In the test, {savedComparedWithCurrent.both.total.slower} of {testPatients} patients got a slower trip with both ideas.
        The second patient of the story needed {times(SECOND).map(formatDuration).join(', then ')}. All trips are simulated.
      </p>
      <div className="buttons">
        <button type="button" className="primary" onClick={onExplore}>Explore the city</button>
        <button type="button" onClick={onAgain}>Play again</button>
      </div>
    </div>
  );
}
