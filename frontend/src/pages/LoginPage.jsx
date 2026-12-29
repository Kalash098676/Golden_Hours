import { useState } from 'react';
import { logIn } from '../api/rest.js';
import Logo from '../components/Logo.jsx';
import { useAttempt } from '../hooks/useAttempt.js';

export default function LoginPage({ message, onLogIn }) {
  const [sending, setSending] = useState(false);
  const [visible, setVisible] = useState(false);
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
    <main className="centre-page">
      <form className="login" onSubmit={submit}>
        <Logo />
        <h1>Log in to the simulator</h1>
        {(error || message) && <p className="error" role="alert">{error || message}</p>}
        <label>Username<input name="username" autoComplete="username" autoCapitalize="none" required autoFocus /></label>
        <label>Password<input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required /></label>
        <label className="toggle"><input type="checkbox" checked={visible} onChange={() => setVisible(!visible)} />Show password</label>
        <button type="submit" className="primary" disabled={sending}>{sending ? 'Logging in…' : 'Log in'}</button>
        <a href="#/register">Register a hospital</a>
        <details className="muted">
          <summary>Where do I find an account?</summary>
          <p>Setup creates the accounts <strong>admin</strong>, <strong>dispatcher</strong> and <strong>driver1</strong> to <strong>driver6</strong>. Their passwords are in <code>backend/.env</code>, on the lines that start with SEED_.</p>
        </details>
      </form>
    </main>
  );
}
