// How far the map of a new hospital is.

/** @param {object} map  status, error, roadCount, signalCount and waitsForAdmin from the server */
export function MapState({ map: { status, error, roadCount, signalCount, waitsForAdmin } }) {
  if (waitsForAdmin) {
    return (
      <div role="status">
        <h2>Your map is waiting for an administrator</h2>
        <p>OpenStreetMap did not give the roads to our server. An administrator has to start the download. You do not have to do anything, and this page checks by itself.</p>
      </div>
    );
  }
  if (status === 'FAILED') {
    return (
      <div role="alert">
        <h2>The map could not be built</h2>
        <p className="error">{error}</p>
        <p className="muted">An administrator can start it again. If the place was wrong, register again with another one.</p>
      </div>
    );
  }
  if (status !== 'READY') {
    return (
      <div role="status">
        <h2>Building your map</h2>
        <p>The roads around your hospital are downloaded from OpenStreetMap. This takes about a minute, and longer if its servers are busy. This page checks by itself.</p>
        {error && <p className="muted">The last try failed: {error} It is tried again.</p>}
      </div>
    );
  }
  return (
    <div role="status">
      <h2>Ready</h2>
      <p>Your map has {roadCount.toLocaleString()} roads. <SignalNote count={signalCount} /></p>
    </div>
  );
}

/** Signals are never invented: if nobody has marked them in OpenStreetMap, there are none. */
export const SignalNote = ({ count }) => (count === 0
  ? <>OpenStreetMap has no traffic signals marked in this area, so there are none to simulate.</>
  : <>OpenStreetMap has traffic signals at {count} {count === 1 ? 'junction' : 'junctions'}. GoldenHour simulates them and controls no real light.</>);
