import { useState } from 'react';
import { searchAddress } from '../map/search.js';
import { askOwnPlace } from '../ownPlace.js';

/** Two ways to a place besides tapping on the map: an address, or where this device is. */
export default function PlaceSearch({ label, onFound, withSearch = true }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run(action) {
    setBusy(true);
    setProblem('');
    setFound(null);
    try {
      await action();
    } catch (error) {
      setProblem(error.message);
    }
    setBusy(false);
  }
  const search = () => run(async () => {
    const list = await searchAddress(text);
    if (list.length === 0) setProblem('Nothing was found. Write the city too, or tap the place on the map.');
    else setFound(list);
  });

  return (
    <div className="place-search">
      {withSearch && (
        <>
          <label>{label}
            <input
              type="search" value={text} maxLength="200" autoComplete="off" placeholder="Hospital or street, city"
              onChange={(event) => setText(event.target.value)}
              // Enter searches, and does not send the whole form.
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (!busy) search(); } }}
            />
          </label>
          <button type="button" disabled={busy} onClick={search}>Search</button>
        </>
      )}
      <button type="button" disabled={busy} onClick={() => run(async () => onFound((await askOwnPlace()).position))}>Use my location</button>
      {problem && <p className="error" role="alert">{problem}</p>}
      {found && (
        <ul className="found-list" aria-label="Places found">
          {found.map(({ name, position }, i) => (
            <li key={i}><button type="button" onClick={() => { onFound(position); setFound(null); }}>{name}</button></li>
          ))}
        </ul>
      )}
      {withSearch && <p className="muted">What you search for is sent to OpenStreetMap. Your location is not.</p>}
    </div>
  );
}
