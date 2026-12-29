/** Shown only when moving a free ambulance would clearly shorten the average drive. */
export default function MoveSuggestion({ suggestion, disabled, onMove }) {
  if (!suggestion) return null;
  const { code, road, beforeSeconds, afterSeconds } = suggestion;
  return (
    <section className="suggestion" role="status">
      <h2>Close the gap</h2>
      <p>
        Move {code} to {road}. The average drive to a new patient falls from {Math.round(beforeSeconds)} to{' '}
        {Math.round(afterSeconds)} seconds.
      </p>
      <div className="buttons"><button type="button" disabled={disabled} onClick={() => onMove(suggestion)}>Move {code}</button></div>
    </section>
  );
}
