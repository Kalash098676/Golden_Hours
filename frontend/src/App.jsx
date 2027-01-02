import { lazy, Suspense, useEffect, useState } from 'react';
import { getRegistrations, logOutOnServer } from './api/rest.js';
import { endSession, getSession, onStorageChange, saveSession, whenSessionEnds } from './api/session.js';
import Sidebar, { readNarrow } from './components/Sidebar.jsx';
import ThemeButton from './components/ThemeButton.jsx';
import { AreaGate } from './state/area.jsx';
import { APP_PATHS, isKnown, PUBLIC_PAGES, readPath } from './publicPages.js';

// Each page is a separate download, so the home page does not load the map library.
const DemoPage = lazy(() => import('./pages/DemoPage.jsx'));
const PhonePage = lazy(() => import('./pages/PhonePage.jsx'));
const RegisterPage = lazy(() => import('./pages/RegisterPage.jsx'));
const BookPage = lazy(() => import('./pages/BookPage.jsx'));
const TrackPage = lazy(() => import('./pages/TrackPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));
const NoAccessPage = lazy(() => import('./pages/NoAccessPage.jsx'));
const LoginPage = lazy(() => import('./pages/LoginPage.jsx'));

// Hiding a page is only for convenience. The server checks every request.
const PAGES = [
  { path: 'live', label: 'Live map', icon: 'map', roles: ['admin', 'dispatcher'], Page: lazy(() => import('./pages/LivePage.jsx')) },
  { path: 'race', label: 'Race', icon: 'race', roles: ['admin', 'dispatcher'], wholeService: true, Page: lazy(() => import('./pages/RacePage.jsx')) },
  { path: 'analytics', label: 'Analytics', icon: 'chart', roles: ['admin', 'dispatcher'], wholeService: true, Page: lazy(() => import('./pages/AnalyticsPage.jsx')) },
  { path: 'manage', label: 'Manage', icon: 'settings', roles: ['admin'], Page: lazy(() => import('./pages/AdminPage.jsx')) },
  { path: 'hospital', label: 'Our hospital', icon: 'hospital', roles: ['hospital'], Page: lazy(() => import('./pages/HospitalPage.jsx')) },
  { path: 'job', label: 'My job', icon: 'job', roles: ['driver'], Page: lazy(() => import('./pages/DriverPage.jsx')) },
];

const PUBLIC = {
  home: lazy(() => import('./pages/HomePage.jsx')),
  solution: lazy(() => import('./pages/SolutionPage.jsx')),
  results: lazy(() => import('./pages/ResultsPage.jsx')),
  guide: lazy(() => import('./pages/GuidePage.jsx')),
  hospitals: lazy(() => import('./pages/HospitalsPage.jsx')),
};

const REQUEST_CHECK_MS = 60_000;

/** A page with one card on the navy street background. */
const CardPage = ({ children }) => <Suspense fallback={<Loading />}>{children}<ThemeButton className="theme-button theme-corner" /></Suspense>;

const Loading = () => <main className="loading"><p className="sr-only" role="status">Loading…</p><div className="skeleton" /><div className="skeleton" /><div className="skeleton" /></main>;

export default function App() {
  const [user, setUser] = useState(() => getSession()?.user ?? null);
  const [message, setMessage] = useState('');
  const [path, setPath] = useState(readPath);
  const [connection, setConnection] = useState(null); // null: this page has no live data
  const [narrow, setNarrow] = useState(readNarrow); // the menu shows only icons
  const [areaKey, setAreaKey] = useState(''); // an admin has chosen another area, so the page starts again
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

  const pages = PAGES.filter(({ roles, wholeService }) => roles.includes(user?.role) && !(wholeService && user.hospitalId)); // some dispatchers belong to one hospital
  const page = pages.find((candidate) => candidate.path === path) ?? pages[0];
  const refused = Boolean(user) && APP_PATHS.includes(path) && page?.path !== path;
  const [area, section] = path.split('/');
  const publicArea = !user && path === '' ? 'home' : area;
  const PublicPage = Object.hasOwn(PUBLIC, publicArea) ? PUBLIC[publicArea] : null;

  const phoneCode = path.startsWith('phone/') ? path.slice('phone/'.length) : null;

  let title = 'Log in';
  if (!isKnown(path)) title = 'Page not found';
  else if (PublicPage) title = PUBLIC_PAGES[publicArea].title;
  else if (path === 'demo') title = 'Live simulation';
  else if (area === 'register') title = 'Register your hospital';
  else if (area === 'book') title = 'Request an ambulance';
  else if (area === 'track') title = 'Your ambulance';
  else if (phoneCode) title = 'Share location';
  else if (refused) title = 'No access';
  else if (user) title = page.label;
  useEffect(() => { document.title = `${title} | GoldenHour`; }, [title]);

  if (!isKnown(path)) return <CardPage><NotFoundPage /></CardPage>;

  if (PublicPage) return <Suspense fallback={<Loading />}><PublicPage user={user} section={section} /></Suspense>;

  if (path === 'demo') return <Suspense fallback={<Loading />}><DemoPage /></Suspense>;

  if (area === 'register') return <CardPage><RegisterPage code={section} /></CardPage>;

  if (area === 'book') return <CardPage><BookPage key={section} code={section} /></CardPage>;

  if (area === 'track') return <CardPage><TrackPage key={section} code={section} /></CardPage>;

  if (phoneCode) return <CardPage><PhonePage key={phoneCode} code={phoneCode} /></CardPage>;

  if (!user) {
    // The address stays the same, so logging in leads to the page that was asked for.
    return (
      <CardPage>
        <LoginPage
          message={message}
          onLogIn={(session) => {
            saveSession(session);
            setMessage('');
            setUser(session.user);
          }}
        />
      </CardPage>
    );
  }

  function logOut() {
    logOutOnServer();
    window.location.hash = '#/';
    endSession();
  }

  return (
    <div className={`shell${narrow ? ' narrow' : ''}${pages.length === 1 ? ' single' : ''}`}>
      <Sidebar pages={pages} current={refused ? null : page.path} user={user} requests={requests} connection={connection} onNarrow={setNarrow} onArea={setAreaKey} onLogOut={logOut} />
      <Suspense fallback={<Loading />}>
        {refused ? <NoAccessPage own={page} /> : <AreaGate key={areaKey}><page.Page user={user} onConnection={setConnection} onRequests={setRequests} /></AreaGate>}
      </Suspense>
    </div>
  );
}
