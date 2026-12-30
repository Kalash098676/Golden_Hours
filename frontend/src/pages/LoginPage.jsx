import { useState } from 'react';
import { logIn } from '../api/rest.js';
import Logo from '../components/Logo.jsx';
import { readLanguage, TEXTS } from '../driverText.js';
import { useAttempt } from '../hooks/useAttempt.js';

export default function LoginPage({ message, onLogIn }) {
  const [sending, setSending] = useState(false);
  const [visible, setVisible] = useState(false);
  const { error, attempt } = useAttempt();
  const [language] = useState(readLanguage); // chosen earlier on the driver page of this phone
  const text = TEXTS[language];

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    const session = await attempt(() => logIn(form.get('username'), form.get('password'), form.has('keep')));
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
        <div lang={language}>
          <label className="toggle"><input type="checkbox" name="keep" aria-describedby="keep-help" />{text.keepLogin}</label>
          <p id="keep-help" className="muted">{text.keepLoginInfo}</p>
        </div>
        <button type="submit" className="primary" disabled={sending}>{sending ? 'Logging in…' : 'Log in'}</button>
        <details className="muted">
          <summary>Forgot password?</summary>
          <p lang={language}>{text.forgotDriver}</p>
          <p>Hospitals: ask the administrator who approved your registration. You get a new password, and old logins end.</p>
        </details>
        <p className="muted">New hospital? <a href="#/register">Register here</a></p>
      </form>
    </main>
  );
}
