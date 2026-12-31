import { useEffect, useState } from 'react';
import { getCoverage, getOverview } from '../api/rest.js';
import { formatDuration } from '../labels.js';

const EVERY_MS = 5000;

const upTime = (seconds) => (seconds < 3600 ? `${Math.floor(seconds / 60)} min` : `${Math.floor(seconds / 3600)} h ${Math.floor(seconds / 60) % 60} min`);
const Tile = ({ name, value, children }) => <div><dt>{name}</dt><dd>{value}</dd><dd className="muted">{children}</dd></div>;

/** With real ambulances: how old the last backup is. */
function Backup({ at }) {
  const hours = at === null ? null : Math.floor((Date.now() - new Date(at)) / 3_600_000);
  return <Tile name="Last backup" value={hours === null ? 'Never' : hours < 1 ? 'Less than 1 h ago' : hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`}>one a day is planned, see "npm run backup"</Tile>;
}

/** The live city, all saved emergencies and the server at a glance. */
export default function AdminOverview() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = () => Promise.all([getOverview(), getCoverage()]).then(
      ([overview, coverage]) => { if (active) { setData({ ...overview, coverage }); setError(''); } },
      (loadError) => active && setError(loadError.message),
    );
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => { active = false; clearInterval(timer); };
  }, []);

  if (!data) return <p className={error ? 'error' : 'muted'} role="status">{error || 'Loading…'}</p>;
  const { live: { ambulances, emergencies, beds }, saved, system, coverage: { now } } = data;
  return (
    <>
      {error && <p className="error" role="alert">{error} The numbers below are the last known ones.</p>}
      <section>
        <h2>Right now</h2>
        <dl className="tiles">
          <Tile name="Open emergencies" value={emergencies.open}>{emergencies.critical} critical, {emergencies.waiting} waiting for an ambulance</Tile>
          <Tile name="Free ambulances" value={`${ambulances.free} of ${ambulances.total}`}>{ambulances.onTrip} on a trip{ambulances.total > 0 && ` (${Math.round((ambulances.onTrip / ambulances.total) * 100)}% in use)`}</Tile>
          <Tile name="Map coverage" value={now ? `${Math.round(now.shares.at(-1) * 100)}%` : 'None'}>of expected calls within 4 minutes, without red lights</Tile>
          <Tile name="Free beds" value={`${beds.free} of ${beds.total}`}>{beds.unknown ? `${beds.unknown} hospitals have not reported lately` : 'in all hospitals'}</Tile>
        </dl>
      </section>
      <section>
        <h2>All saved emergencies</h2>
        <dl className="tiles">
          <Tile name="Total" value={saved.total.toLocaleString()}>since the database was set up</Tile>
          <Tile name="Completed" value={saved.completed.toLocaleString()}>patient reached a hospital</Tile>
          <Tile name="Cancelled" value={saved.cancelled.toLocaleString()}>and {saved.interrupted.toLocaleString()} ended by a server restart</Tile>
          <Tile name="Average response" value={saved.averageResponseSeconds == null ? 'None yet' : formatDuration(saved.averageResponseSeconds)}>from the call to the patient</Tile>
        </dl>
      </section>
      <section>
        <h2>System</h2>
        <dl className="tiles">
          <Tile name="Database" value={system.databaseMs === null ? 'No answer' : `${system.databaseMs} ms`}>time for one answer</Tile>
          <Tile name="Live connections" value={system.clients}>open pages with a login</Tile>
          <Tile name="Running for" value={upTime(system.upSeconds)}>since the last restart</Tile>
          <Tile name="Memory" value={`${system.memoryMb} MB`}>used by the server</Tile>
          {beds.unknown !== undefined && system.backupAt !== undefined && <Backup at={system.backupAt} />}
        </dl>
      </section>
      {beds.unknown === undefined && <p className="muted">All emergencies, trips and beds are simulated.</p>}
    </>
  );
}
