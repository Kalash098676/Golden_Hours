import { STATUSES } from '../labels.js';

const STEPS = ['TO_PATIENT', 'ON_SCENE', 'TO_HOSPITAL'];

/** The three parts of a trip, with the finished and current ones marked. */
export default function TripSteps({ status, labels = STATUSES }) {
  const current = status === 'COMPLETED' ? STEPS.length : STEPS.indexOf(status);
  return (
    <ol className="steps">
      {STEPS.map((step, i) => (
        <li key={step} className={i < current ? 'done' : undefined} aria-current={i === current ? 'step' : undefined}>
          {labels[step]}
        </li>
      ))}
    </ol>
  );
}
