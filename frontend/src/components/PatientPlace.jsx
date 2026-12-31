const FIELDS = ['address', 'landmark', 'floor', 'access'];
const WORTH_SAYING_M = 40; // nearer than this, the crew sees the place from the end of the route

/** Where exactly the patient is. Shows nothing when nobody wrote anything and the route ends close to the place. */
export default function PatientPlace({ emergency: { place, pinMeters }, labels, describeWalk }) {
  const written = FIELDS.filter((field) => place?.[field]);
  const isFar = pinMeters > WORTH_SAYING_M;
  if (written.length === 0 && !isFar) return null;
  return (
    <div className="patient-place">
      {written.length > 0 && (
        <dl>
          {written.map((field) => <div key={field}><dt>{labels[field]}</dt><dd>{place[field]}</dd></div>)}
        </dl>
      )}
      {isFar && <p>{describeWalk(pinMeters)}</p>}
    </div>
  );
}
