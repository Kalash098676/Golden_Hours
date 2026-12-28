import { useState } from 'react';
import { logIn } from '../api/rest.js';
import { useAttempt } from '../hooks/useAttempt.js';

export default function LoginPage({ message, onLogIn }) {
  const [sending, setSending] = useState(false);
  const { error, attempt } = useAttempt();

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    const session = await attempt(() => logIn(form.get('username'), form.get('password')));
    setSending(false);
    if (session) onLogIn(session);
  }

  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1>GoldenHour</h1>
        <p className="muted">Ambulance green corridor simulator for Indiranagar, Bengaluru</p>
        {(error || message) && <p className="error" role="alert">{error || message}</p>}
        <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button type="submit" className="primary" disabled={sending}>{sending ? 'Logging in…' : 'Log in'}</button>
      </form>
    </main>
  );
}
