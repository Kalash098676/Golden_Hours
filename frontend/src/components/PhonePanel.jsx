import { useState } from 'react';
import { invitePhone, stopPhones } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';

const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);

/** Lets staff invite a real phone to the live map. */
export default function PhonePanel({ phones, disabled, onShow }) {
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const { error, attempt } = useAttempt();

  async function invite() {
    const answer = await attempt(invitePhone);
    if (!answer) return;
    setCopied(false);
    setLink(`${window.location.origin}/#/phone/${answer.code}`);
  }

  async function copy() {
    if (await attempt(async () => { await navigator.clipboard.writeText(link); return true; })) setCopied(true);
  }

  async function stop() {
    await attempt(stopPhones);
    setLink('');
  }

  return (
    <section>
      <h2>Phones</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="muted">A real phone can move on this map. It is not sent to patients, and its positions are not saved.</p>
      {link && (
        <>
          <label className="phone-invite muted">Open this link on the phone. It works for 2 hours, for one phone.
            <input className="phone-link" readOnly value={link} onFocus={(event) => event.target.select()} />
          </label>
          {isLocal && <p className="muted">This address works only on this computer. For a phone, use the published website.</p>}
        </>
      )}
      {phones.length > 0 && (
        <ul className="phone-list">
          {phones.map(({ id, name, position }) => (
            <li key={id}><strong>{name}</strong><button type="button" className="link" onClick={() => onShow(position)}>Show on map</button></li>
          ))}
        </ul>
      )}
      <div className="buttons spaced">
        <button type="button" disabled={disabled} onClick={invite}>{link ? 'New link' : 'Invite a phone'}</button>
        {link && <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>}
        {(link || phones.length > 0) && <button type="button" disabled={disabled} onClick={stop}>Stop all phones</button>}
      </div>
    </section>
  );
}
