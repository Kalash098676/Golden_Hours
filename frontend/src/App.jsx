import { useEffect, useState } from 'react';
import { endSession, getSession, saveSession, whenSessionEnds } from './api/session.js';
import StatusBadge from './components/StatusBadge.jsx';
import AdminPage from './pages/AdminPage.jsx';
import AnalyticsPage from './pages/AnalyticsPage.jsx';
import DriverPage from './pages/DriverPage.jsx';
import LivePage from './pages/LivePage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import RacePage from './pages/RacePage.jsx';

// Hiding a page is only for convenience. The server checks every request.
const PAGES = [
  { path: 'live', label: 'Live map', roles: ['admin', 'dispatcher'], Page: LivePage },
  { path: 'race', label: 'Race', roles: ['admin', 'dispatcher'], Page: RacePage },
  { path: 'analytics', label: 'Analytics', roles: ['admin', 'dispatcher'], Page: AnalyticsPage },
  { path: 'manage', label: 'Manage', roles: ['admin'], Page: AdminPage },
  { path: 'job', label: 'My job', roles: ['driver'], Page: DriverPage },
];

const readPath = () => window.location.hash.replace(/^#\/?/, '');

export default function App() {
  const [user, setUser] = useState(() => getSession()?.user ?? null);
  const [message, setMessage] = useState('');
  const [path, setPath] = useState(readPath);
  const [connection, setConnection] = useState(null); // null: this page has no live data

  useEffect(() => {
    const update = () => setPath(readPath());
    window.addEventListener('hashchange', update);
    whenSessionEnds((reason) => {
      setUser(null);
      setMessage(reason);
    });
    return () => window.removeEventListener('hashchange', update);
  }, []);

  if (!user) {
    return (
      <LoginPage
        message={message}
        onLogIn={(session) => {
          saveSession(session);
          setMessage('');
          setUser(session.user);
        }}
      />
    );
  }

  const pages = PAGES.filter(({ roles }) => roles.includes(user.role));
  const { path: activePath, Page } = pages.find((page) => page.path === path) ?? pages[0];

  return (
    <div className="shell">
      <header className="topbar">
        <h1>GoldenHour</h1>
        <nav aria-label="Pages">
          {pages.map((page) => (
            <a key={page.path} href={`#/${page.path}`} aria-current={page.path === activePath ? 'page' : undefined}>
              {page.label}
            </a>
          ))}
        </nav>
        <div className="account">
          {connection && <StatusBadge connection={connection} />}
          <span className="muted">{user.username}</span>
          <button type="button" onClick={() => endSession()}>Log out</button>
        </div>
      </header>
      <Page user={user} onConnection={setConnection} />
    </div>
  );
}
