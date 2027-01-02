import { BOOKING_ANSWERS } from '../labels.js';

const FIELDS = ['address', 'landmark', 'floor', 'access'];
const WORTH_SAYING_M = 40; // nearer than this, the crew sees the place from the end of the route

/** Where exactly the patient is. Shows nothing when nobody wrote anything and the route ends close to the place. */
export default function PatientPlace({ emergency: { place, pinMeters, phone, answers = [] }, labels, describeWalk, answerLabels = BOOKING_ANSWERS }) {
  const written = FIELDS.filter((field) => place?.[field]);
  const isFar = pinMeters > WORTH_SAYING_M;
  if (written.length === 0 && !isFar && !phone) return null;
  return (
    <div className="patient-place">
      {phone && <p><a href={`tel:${phone}`}>{phone}</a>{answers.length > 0 && <>: <strong>{answers.map((answer) => answerLabels[answer]).join(', ')}</strong></>}</p>}
      {written.length > 0 && (
        <dl>
          {written.map((field) => <div key={field}><dt>{labels[field]}</dt><dd>{place[field]}</dd></div>)}
        </dl>
      )}
      {isFar && <p>{describeWalk(pinMeters)}</p>}
    </div>
  );
}
