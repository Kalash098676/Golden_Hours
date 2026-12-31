import { useCallback, useEffect, useState } from 'react';
import { addLogin, getHospitals, getUsers, resetLoginPassword, resetTwoFactor, setLoginDisabled } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import { useSearch } from '../hooks/useSearch.jsx';
import { getSession, saveSession } from '../api/session.js';
import NewPassword from './NewPassword.jsx';
import RemoveButton from './RemoveButton.jsx';
import TwoFactorSetup from './TwoFactorSetup.jsx';

const ROLES = { admin: 'Admin', dispatcher: 'Dispatcher', hospital: 'Hospital', driver: 'Driver' };

/** Every login. Hospitals manage their drivers themselves. */
export default function UserList() {
  const [users, setUsers] = useState(null);
  const [role, setRole] = useState('dispatcher'); // of the new login
  const [securing, setSecuring] = useState(false);
  const own = getSession()?.user.username;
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
      <p className="muted">Give every person an own login, so that the activity log shows who did something. Hospitals add their own drivers, and a hospital gets its login when you approve its request.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {search}
      {users.some(({ username, twoFactor }) => username === own && !twoFactor) && (
        <div className="notice">
          <p>Your login is protected only by a password.</p>
          {securing
            ? <TwoFactorSetup onDone={(session) => { saveSession(session); setSecuring(false); attempt(load); }} />
            : <button type="button" onClick={() => setSecuring(true)}>Add a second login step</button>}
        </div>
      )}
      {Object.entries(ROLES).map(([kind, name]) => {
        const list = users.filter((user) => user.role === kind && matches(`${user.username} ${user.person ?? ''}`));
        return (
          <div key={kind}>
            <h2>{name} <span className="muted">{list.length}</span></h2>
            <ul className="rows">
              {list.map(({ id, username, disabled, hospitalId, staff, person, twoFactor }) => (
                <li key={id}>
                  <span><strong>{username}</strong>{person && ` ${person}`}{hospitalId && <><br /><span className="muted">{staff ? 'Works at' : 'Only'} {hospitals.find((hospital) => hospital.id === hospitalId)?.name ?? 'a closed hospital'}</span></>}</span>
                  <span className={`badge ${disabled ? '' : 'badge-green'}`}>{disabled ? 'Cannot log in' : 'Can log in'}</span>
                  {(kind === 'dispatcher' || kind === 'admin' || staff || twoFactor) && username !== own && (
                    <span className="buttons">
                      {(kind !== 'hospital' || staff) && (
                        <>
                          {disabled
                            ? <button type="button" onClick={() => change(() => setLoginDisabled(id, false))}>Enable</button>
                            : <RemoveButton label="Disable" onConfirm={() => change(() => setLoginDisabled(id, true))} />}
                          <RemoveButton label="Reset password" onConfirm={() => change(() => resetLoginPassword(id), true)} />
                        </>
                      )}
                      {twoFactor && <RemoveButton label="Reset second step" onConfirm={() => change(() => resetTwoFactor(id))} />}
                    </span>
                  )}
                  {login?.username === username && <NewPassword {...login} receiver="this person" onClose={() => setLogin(null)} />}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <form className="add-form" onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); change(() => addLogin({ role, hospitalId: form.get('hospital') || undefined, person: form.get('person').trim() || undefined }), true); }}>
        <label>New login for
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="dispatcher">A dispatcher</option>
            <option value="hospital">Hospital staff</option>
            <option value="admin">An admin</option>
          </select>
        </label>
        <label>Name of the person<input name="person" maxLength="60" autoComplete="off" /></label>
        {role !== 'admin' && (
          <label>{role === 'hospital' ? 'Works at' : 'Sees'}
            <select key={role} name="hospital" defaultValue="" required={role === 'hospital'}>
              <option value="">{role === 'hospital' ? 'Choose a hospital' : 'All calls'}</option>
              {hospitals.map(({ id, name }) => <option key={id} value={id}>{role === 'hospital' ? name : `Only ${name}`}</option>)}
            </select>
          </label>
        )}
        <button type="submit" className="primary">{`Add ${{ dispatcher: 'dispatcher', hospital: 'staff', admin: 'admin' }[role]}`}</button>
      </form>
    </section>
  );
}
