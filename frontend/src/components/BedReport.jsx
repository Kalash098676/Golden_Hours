import { describeBeds } from '../labels.js';
import { NumberField } from './HospitalFields.jsx';

/** A real hospital says how many beds are free. An old number counts as unknown. */
export default function BedReport({ beds, onReport }) {
  const { freeBeds, totalBeds, bedsAt } = beds;
  return (
    <section>
      <h2>Free beds</h2>
      <p className={freeBeds === null ? 'notice' : undefined}>{describeBeds(beds)}</p>
      <form key={`${freeBeds} ${bedsAt}`} className="add-form" onSubmit={(event) => { event.preventDefault(); onReport(Number(new FormData(event.currentTarget).get('freeBeds'))); }}>
        <NumberField label="Beds free for new patients" name="freeBeds" min="0" max={totalBeds} defaultValue={freeBeds ?? ''} />
        <button type="submit" className={freeBeds === null ? 'primary' : undefined}>Confirm</button>
      </form>
      <p className="muted">Do not count beds for patients who are on the way to you. A number counts for 2 hours, then dispatchers see "unknown".</p>
    </section>
  );
}
