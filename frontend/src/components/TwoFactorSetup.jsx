import { useState } from 'react';
import { confirmTwoFactor, startTwoFactor } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';
import CopyButton from './CopyButton.jsx';

/** The field for the 6 digits. Phones offer the number keys. */
export const CodeField = () => (
  <label>Code from your app
    <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength="6" title="6 digits" required autoFocus />
  </label>
);

/**
 * Connects an authenticator app with this login.
 * @param {string} [token]  of a login that may do nothing else yet. Without it, the person types the password again
 * @param {(session: object) => void} onDone  receives the new login, because the old ones end
 */
export default function TwoFactorSetup({ token, onDone }) {
  const [setup, setSetup] = useState(null); // { secret, link }
  const [busy, setBusy] = useState(false);
  const { error, attempt } = useAttempt();

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const answer = await attempt(() => (setup ? confirmTwoFactor(form.get('code').trim(), token) : startTwoFactor(form.get('password') ?? undefined, token)));
    setBusy(false);
    if (answer && setup) onDone(answer);
    else if (answer) setSetup(answer);
  }
  return (
    <form key={setup ? 'code' : 'start'} className="two-factor" onSubmit={submit}>
      {!setup && <p>After the password, you type a code from an app on your phone. Install one first, for example Google Authenticator or Aegis.</p>}
      {!setup && !token && <label>Your password again<input name="password" type="password" autoComplete="current-password" required /></label>}
      {setup && (
        <>
          <p>Add a new account in the app, choose to type the key yourself, and enter this key. Nobody else may see it.</p>
          <p className="password">{setup.secret.match(/.{4}/g).join(' ')}</p>
          <div className="buttons">
            <CopyButton label="Copy key" text={setup.secret} />
            <a href={setup.link}>Open the app on this phone</a>
          </div>
          <CodeField />
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>{setup ? 'Turn on' : 'Show the key'}</button>
    </form>
  );
}
