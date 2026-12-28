export default function FleetList({ ambulances, codes, onSelect }) {
  return (
    <section>
      <h2>Ambulances</h2>
      <ul className="fleet">
        {ambulances.map(({ id, status, speedKmh }) => (
          <li key={id}>
            <button type="button" onClick={() => onSelect(id)} aria-label={`Show ${codes[id]} on the map`}>
              <strong>{codes[id]}</strong>
              <span>{status}</span>
              <span className="muted">{speedKmh > 0 ? `${speedKmh} km/h` : 'Parked'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
