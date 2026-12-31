import { useCallback, useEffect, useState } from 'react';
import { addDispatcher, getHospitals, getUsers, resetDispatcherPassword, setDispatcherDisabled } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useSearch } from '../hooks/useSearch.jsx';
import NewPassword from './NewPassword.jsx';
import RemoveButton from './RemoveButton.jsx';

const ROLES = { admin: 'Admin', dispatcher: 'Dispatcher', hospital: 'Hospital', driver: 'Driver' };

/** Every login. Only dispatchers can be changed here. */
export default function UserList() {
  const [users, setUsers] = useState(null);
  const [login, setLogin] = useState(null); // a password that was just made
  const { error, attempt } = useAttempt();
  const [search, matches] = useSearch('Search users');
  const [hospitals, setHospitals] = useState([]);
  const load = useCallback(async () => {
    const [list, places] = await Promise.all([getUsers(), getHospitals()]);
    setUsers(list);
    setHospitals(places);
  }, []);
  useEffect(() => { attempt(load); }, [attempt, load]);

  async function change(request, showsPassword = false) {
    setLogin(null);
    const answer = await attempt(async () => {
      const result = await request();
      await load();
      return result;
    });
    if (answer && showsPassword) setLogin(answer);
  }

  if (!users) return <p className={error ? 'error' : 'muted'} role="status">{error || 'Loading…'}</p>;
  return (
    <section>
      <p className="muted">You can add and change dispatchers here. Hospitals add their own drivers, and a hospital gets its login when you approve its request.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {search}
      {Object.entries(ROLES).map(([role, name]) => {
        const list = users.filter((user) => user.role === role && matches(user.username));
        return (
          <div key={role}>
            <h2>{name} <span className="muted">{list.length}</span></h2>
            <ul className="rows">
              {list.map(({ id, username, disabled, hospitalId }) => (
                <li key={id}>
                  <span><strong>{username}</strong>{hospitalId && <><br /><span className="muted">Only {hospitals.find((hospital) => hospital.id === hospitalId)?.name ?? 'a closed hospital'}</span></>}</span>
                  <span className={`badge ${disabled ? '' : 'badge-green'}`}>{disabled ? 'Cannot log in' : 'Can log in'}</span>
                  {role === 'dispatcher' && (
                    <span className="buttons">
                      {disabled
                        ? <button type="button" onClick={() => change(() => setDispatcherDisabled(id, false))}>Enable</button>
                        : <RemoveButton label="Disable" onConfirm={() => change(() => setDispatcherDisabled(id, true))} />}
                      <RemoveButton label="Reset password" onConfirm={() => change(() => resetDispatcherPassword(id), true)} />
                    </span>
                  )}
                  {login?.username === username && <NewPassword {...login} receiver="the dispatcher" onClose={() => setLogin(null)} />}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <form className="add-form" onSubmit={(event) => { event.preventDefault(); const place = new FormData(event.currentTarget).get('hospital'); change(() => addDispatcher(place || undefined), true); }}>
        <label>New dispatcher sees
          <select name="hospital" defaultValue="">
            <option value="">All calls</option>
            {hospitals.map(({ id, name }) => <option key={id} value={id}>Only {name}</option>)}
          </select>
        </label>
        <button type="submit" className="primary">Add dispatcher</button>
      </form>
    </section>
  );
}
