import { lazy, Suspense, useEffect, useState } from 'react';
import { getRegistrations } from './api/rest.js';
import { endSession, getSession, onStorageChange, saveSession, whenSessionEnds } from './api/session.js';
import Logo from './components/Logo.jsx';
import StatusBadge from './components/StatusBadge.jsx';
import { isKnown, PUBLIC_PAGES, readPath } from './publicPages.js';

// Each page is a separate download, so the home page does not load the map library.
const DemoPage = lazy(() => import('./pages/DemoPage.jsx'));
const PhonePage = lazy(() => import('./pages/PhonePage.jsx'));
const RegisterPage = lazy(() => import('./pages/RegisterPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));
const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));

// Hiding a page is only for convenience. The server checks every request.
const PAGES = [
  { path: 'live', label: 'Live map', roles: ['admin', 'dispatcher'], Page: lazy(() => import('./pages/LivePage.jsx')) },
  { path: 'race', label: 'Race', roles: ['admin', 'dispatcher'], Page: lazy(() => import('./pages/RacePage.jsx')) },
  { path: 'analytics', label: 'Analytics', roles: ['admin', 'dispatcher'], Page: lazy(() => import('./pages/AnalyticsPage.jsx')) },
  { path: 'manage', label: 'Manage', roles: ['admin'], Page: lazy(() => import('./pages/AdminPage.jsx')) },
  { path: 'hospital', label: 'Our hospital', roles: ['hospital'], Page: lazy(() => import('./pages/HospitalPage.jsx')) },
  { path: 'job', label: 'My job', roles: ['driver'], Page: lazy(() => import('./pages/DriverPage.jsx')) },
];

const PUBLIC = {
  home: lazy(() => import('./pages/HomePage.jsx')),
  solution: lazy(() => import('./pages/SolutionPage.jsx')),
  results: lazy(() => import('./pages/ResultsPage.jsx')),
  guide: lazy(() => import('./pages/GuidePage.jsx')),
  hospitals: lazy(() => import('./pages/HospitalsPage.jsx')),
};

const REQUEST_CHECK_MS = 60_000;

const Loading = () => <main className="loading"><p className="sr-only" role="status">Loading…</p><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></main>;

export default function App() {
  const [user, setUser] = useState(() => getSession()?.user ?? null);
  const [message, setMessage] = useState('');
  const [path, setPath] = useState(readPath);
  const [connection, setConnection] = useState(null); // null: this page has no live data
  const [requests, setRequests] = useState(0); // hospitals that wait for an admin

  useEffect(() => {
    const update = () => setPath(readPath());
    window.addEventListener('hashchange', update);
    window.addEventListener('storage', onStorageChange);
    whenSessionEnds((reason) => {
      setUser(null);
      setMessage(reason);
    });
    return () => {
      window.removeEventListener('hashchange', update);
      window.removeEventListener('storage', onStorageChange);
    };
  }, []);

  const isAdmin = user?.role === 'admin';
  useEffect(() => {
    if (!isAdmin) return undefined;
    // Only a hint, so a failed check is tried again later without a message.
    const check = () => getRegistrations().then((list) => setRequests(list.length), () => {});
    check();
    const timer = setInterval(check, REQUEST_CHECK_MS);
    return () => clearInterval(timer);
  }, [isAdmin]);

  const pages = PAGES.filter(({ roles }) => roles.includes(user?.role));
  const page = pages.find((candidate) => candidate.path === path) ?? pages[0];
  const [area, section] = path.split('/');
  const publicArea = !user && path === '' ? 'home' : area;
  const PublicPage = Object.hasOwn(PUBLIC, publicArea) ? PUBLIC[publicArea] : null;

  const phoneCode = path.startsWith('phone/') ? path.slice('phone/'.length) : null;

  let title = 'Log in';
  if (!isKnown(path)) title = 'Page not found';
  else if (PublicPage) title = PUBLIC_PAGES[publicArea].title;
  else if (path === 'demo') title = 'Live simulation';
  else if (area === 'register') title = 'Register your hospital';
  else if (phoneCode) title = 'Share location';
  else if (user) title = page.label;
  useEffect(() => { document.title = `${title} | GoldenHour`; }, [title]);

  if (!isKnown(path)) return <Suspense fallback={<Loading />}><NotFoundPage /></Suspense>;

  if (PublicPage) return <Suspense fallback={<Loading />}><PublicPage user={user} section={section} /></Suspense>;

  if (path === 'demo') return <Suspense fallback={<Loading />}><DemoPage /></Suspense>;

  if (area === 'register') return <Suspense fallback={<Loading />}><RegisterPage code={section} /></Suspense>;

  if (phoneCode) return <Suspense fallback={<Loading />}><PhonePage key={phoneCode} code={phoneCode} /></Suspense>;

  if (!user) {
    // The address stays the same, so logging in leads to the page that was asked for.
    return (
      <Suspense fallback={<Loading />}>
        <LoginPage
          message={message}
          onLogIn={(session) => {
            saveSession(session);
            setMessage('');
            setUser(session.user);
          }}
        />
      </Suspense>
    );
  }

  function logOut() {
    window.location.hash = '#/';
    endSession();
  }

  return (
    <div className="shell">
      <header className="topbar">
        <Logo />
        <nav aria-label="Pages">
          {pages.map(({ path: target, label }) => (
            <a key={target} href={`#/${target}`} aria-current={target === page.path ? 'page' : undefined}>
              {label}
              {target === 'manage' && requests > 0 && <span className="count" aria-label={`${requests} waiting for approval`}>{requests}</span>}
            </a>
          ))}
        </nav>
        <div className="account">
          {connection && <StatusBadge connection={connection} />}
          <span className="muted account-name">{user.username}</span>
          <button type="button" onClick={logOut}>Log out</button>
        </div>
      </header>
      <Suspense fallback={<Loading />}>
        <page.Page user={user} onConnection={setConnection} onRequests={setRequests} />
      </Suspense>
    </div>
  );
}
