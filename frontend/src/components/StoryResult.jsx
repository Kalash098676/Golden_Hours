import { FIRST, SECOND } from '../../../backend/src/core/story.js';
import experiment from '../data/experiment.json';
import { formatDuration } from '../labels.js';

const { summary } = experiment;
const seconds = (value) => `${Math.abs(value).toFixed(1)} seconds`;

function difference(change) {
  if (Math.abs(change) < 0.05) return 'No change';
  return `${seconds(change)} ${change < 0 ? 'sooner' : 'later'}`;
}

/** Compares the story just shown with the same story and normal signals. */
export default function StoryResult({ result: { corridor, normal }, onAgain, onExplore }) {
  const rows = [
    { name: 'Critical patient', id: FIRST },
    { name: 'Minor patient', id: SECOND },
  ].map(({ name, id }) => ({
    name,
    normal: normal[id].totalSeconds,
    corridor: corridor[id].totalSeconds,
    change: corridor[id].totalSeconds - normal[id].totalSeconds,
  }));
  const [critical] = rows;

  return (
    <div className="demo-card story-result">
      <h1>The critical patient arrived {critical.change < 0 ? difference(critical.change) : 'no sooner'}{critical.change < 0 && ' with the green corridor'}</h1>
      <table>
        <thead>
          <tr><th scope="col">Call to hospital</th><th scope="col">Normal</th><th scope="col">Corridor</th><th scope="col">Difference</th></tr>
        </thead>
        <tbody>
          {rows.map(({ name, normal: before, corridor: after, change }) => (
            <tr key={name}><th scope="row">{name}</th><td>{formatDuration(before)}</td><td>{formatDuration(after)}</td><td>{difference(change)}</td></tr>
          ))}
        </tbody>
      </table>
      <p>
        Your browser ran the same calls and the same jam twice. One of the two ambulances had to give way at the shared
        junction, so the table shows both patients.
      </p>
      <p className="muted">
        This story was arranged so that every situation happens once. In {summary.races} random races, the corridor saved{' '}
        {summary.meanSavedSeconds} seconds on average. All trips are simulated.
      </p>
      <div className="buttons">
        <button type="button" className="primary" onClick={onExplore}>Explore the city</button>
        <button type="button" onClick={onAgain}>Play again</button>
      </div>
    </div>
  );
}
