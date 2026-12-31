import { useState } from 'react';
import { logIn } from '../api/rest.js';
import Logo from '../components/Logo.jsx';
import { readLanguage, TEXTS } from '../driverText.js';
import TwoFactorSetup, { CodeField } from '../components/TwoFactorSetup.jsx';
import { useAttempt } from '../hooks/useAttempt.js';

export default function LoginPage({ message, onLogIn }) {
  const [sending, setSending] = useState(false);
  const [visible, setVisible] = useState(false);
  const [entered, setEntered] = useState(null); // name and password, while the server waits for the code
  const [setupToken, setSetupToken] = useState(null);
  const { error, setError, attempt } = useAttempt();
  const [language] = useState(readLanguage); // chosen earlier on the driver page of this phone
  const text = TEXTS[language];

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    const login = entered ?? { username: form.get('username'), password: form.get('password'), keep: form.has('keep') };
    let needsCode = false;
    const session = await attempt(async () => {
      try {
        return await logIn(login.username, login.password, login.keep, form.get('code')?.trim());
      } catch (loginError) {
        if (loginError.code !== 'CODE_NEEDED') throw loginError;
        needsCode = true;
        return null;
      }
    });
    setSending(false);
    if (needsCode) setEntered(login);
    else if (session?.user.mustSetUp) setSetupToken(session.token);
    else if (session) onLogIn(session);
  }

  if (setupToken) {
    return (
      <main className="centre-page">
        <div className="login">
          <Logo />
          <h1>Secure your login</h1>
          <p>With real ambulances, a password alone is not enough.</p>
          <TwoFactorSetup token={setupToken} onDone={onLogIn} />
        </div>
      </main>
    );
  }
  if (entered) {
    return (
      <main className="centre-page">
        <form className="login" onSubmit={submit}>
          <Logo />
          <h1>One more step</h1>
          {error && <p className="error" role="alert">{error}</p>}
          <CodeField />
          <button type="submit" className="primary" disabled={sending}>{sending ? 'Logging in…' : 'Log in'}</button>
          <button type="button" className="link" onClick={() => { setEntered(null); setError(''); }}>Use another login</button>
          <p className="muted">Lost your phone? An admin can reset this step for you.</p>
        </form>
      </main>
    );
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
