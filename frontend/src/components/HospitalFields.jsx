// Form fields shared by the Manage page and the public registration.

const SPECIALTIES = ['general', 'cardiac', 'trauma', 'stroke', 'maternity'];

export const NumberField = ({ label, ...props }) => (
  <label>{label}<input type="number" step="1" required {...props} /></label>
);

export function PlaceField({ junctions, label, name = 'place' }) {
  return (
    <label>{label}
      <select name={name} required defaultValue="">
        <option value="" disabled>Choose a junction</option>
        {junctions.map(({ id, name: place }) => <option key={id} value={id}>{place}</option>)}
      </select>
    </label>
  );
}

export const SpecialtyFields = () => (
  <fieldset>
    <legend>Specialties</legend>
    {SPECIALTIES.map((specialty, i) => (
      <label key={specialty} className="check"><input type="checkbox" name="specialties" value={specialty} defaultChecked={i === 0} />{specialty}</label>
    ))}
  </fieldset>
);
