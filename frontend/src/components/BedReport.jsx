import { describeBeds } from '../labels.js';
import { NumberField } from './HospitalFields.jsx';

/** A real hospital says how many beds are free. An old number counts as unknown. */
export default function BedReport({ beds, onReport }) {
  const { freeBeds, freeIcuBeds, totalBeds, bedsAt } = beds;
  return (
    <section>
      <h2>Free beds</h2>
      <p className={freeBeds === null ? 'notice' : undefined}>{describeBeds(beds)}</p>
      <form key={`${freeBeds} ${freeIcuBeds} ${bedsAt}`} className="add-form" onSubmit={(event) => { event.preventDefault(); const values = new FormData(event.currentTarget); onReport(Number(values.get('freeBeds')), values.get('freeIcuBeds') === '' ? null : Number(values.get('freeIcuBeds'))); }}>
        <NumberField label="Beds free for new patients" name="freeBeds" min="0" max={totalBeds} defaultValue={freeBeds ?? ''} />
        <NumberField label="Of these, ICU beds (optional)" name="freeIcuBeds" min="0" max={totalBeds} required={false} defaultValue={freeIcuBeds ?? ''} />
        <button type="submit" className={freeBeds === null ? 'primary' : undefined}>Confirm</button>
      </form>
      <p className="muted">Do not count beds for patients who are on the way to you. A number counts for 2 hours, then dispatchers see "unknown".</p>
    </section>
  );
}
