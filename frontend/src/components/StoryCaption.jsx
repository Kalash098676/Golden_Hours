import { BEAT_KEYS, REPLAY_KEYS } from '../demo/beats.js';

const KEYS = [...BEAT_KEYS, ...REPLAY_KEYS];

/** The story's current moment, over the bottom of the map. */
export default function StoryCaption({ beats, paused, onPause, onLeave }) {
  const beat = beats.at(-1);
  return (
    <div className="story-caption">
      <div className="story-progress" role="img" aria-label={`Moment ${beats.length} of ${KEYS.length}`}>
        {KEYS.map((key, i) => <span key={key} className={i < beats.length ? 'done' : undefined} />)}
      </div>
      <div className="story-text" aria-live="polite">
        <strong>{beat?.title ?? 'Preparing the story…'}</strong>
        {beat && <p>{beat.why}</p>}
      </div>
      <div className="buttons">
        <button type="button" onClick={onPause}>{paused ? 'Continue' : 'Pause'}</button>
        <button type="button" onClick={onLeave}>Skip and explore</button>
      </div>
    </div>
  );
}
