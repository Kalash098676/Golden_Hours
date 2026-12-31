import { useEffect, useState } from 'react';
import { getTrackers, setAlertPhone } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';

/** For an admin: the phone in each vehicle, which gets an SMS when its crew does not answer. Only with real ambulances. */
export default function CrewPhones({ ambulances, onChange }) {
  const [sms, setSms] = useState(null);
  const { error, attempt } = useAttempt();
  useEffect(() => { getTrackers().then((data) => setSms(data.realOnly ? data.sms ?? 'none' : null), () => {}); }, []);
  if (!sms) return null;
  const save = (id, number) => attempt(async () => { await setAlertPhone(id, number); await onChange(); });
  return (
    <section className="trackers">
      <h2>Phones in vehicles</h2>
      <p className={sms === 'fake' || sms === 'none' ? 'notice' : 'muted'}>
        {sms === 'fake' ? 'FAKE SMS: the server only writes a line into its log. Nobody gets a message.' : sms === 'none' ? 'No SMS service is connected, so nobody gets a message.' : 'Used for an SMS when a crew does not answer within 10 seconds.'}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="rows">
        {ambulances.map(({ id, code, alertPhone }) => (
          <li key={`${id} ${alertPhone}`}>
            <span className="row-name"><strong>{code}</strong></span>
            <form onSubmit={(event) => { event.preventDefault(); save(id, new FormData(event.currentTarget).get('number').trim() || null); }}>
              <label>Phone number<input name="number" type="tel" defaultValue={alertPhone ?? ''} maxLength="20" pattern="\+?[0-9 \-]{3,20}" /></label>
              <button type="submit">Save</button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
