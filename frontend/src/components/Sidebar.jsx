import { useState } from 'react';
import AreaChoice from './AreaChoice.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import StatusBadge from './StatusBadge.jsx';
import ThemeButton from './ThemeButton.jsx';

const STORAGE_KEY = 'goldenhour.menu';
const ROLES = { admin: 'Administrator', dispatcher: 'Dispatcher', hospital: 'Hospital', driver: 'Driver' };

/** What was chosen last in this browser. Until then, the menu is narrow on small screens. */
export function readNarrow() {
  let saved = null;
  try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* start with the default */ }
  return saved ? saved === 'narrow' : window.matchMedia('(max-width: 1100px)').matches;
}
function saveNarrow(narrow) {
  try { localStorage.setItem(STORAGE_KEY, narrow ? 'narrow' : 'wide'); } catch { /* only a preference */ }
}

/** The menu after the login: on the left, or along the bottom edge of a phone. */
export default function Sidebar({ pages, current, user, requests, connection, onNarrow, onArea, onLogOut }) {
  const [narrow, setNarrow] = useState(readNarrow);

  function fold() {
    setNarrow(!narrow);
    saveNarrow(!narrow);
    onNarrow(!narrow);
  }

  return (
    <header className="sidebar">
      <Logo />
      {user.role === 'admin' && <AreaChoice onChange={onArea} />}
      <nav aria-label="Pages">
        {pages.map(({ path, label, icon }) => (
          <a key={path} href={`#/${path}`} title={narrow ? label : undefined} aria-current={path === current ? 'page' : undefined}>
            <Icon name={icon} /><span className="word">{label}</span>
            {path === 'manage' && requests > 0 && <span className="count" aria-label={`${requests} waiting for approval`}>{requests}</span>}
          </a>
        ))}
      </nav>
      <div className="sidebar-foot">
        {connection && <StatusBadge connection={connection} />}
        <ThemeButton className="theme-switch" withWord />
        <button type="button" className="fold" aria-expanded={!narrow} title={narrow ? 'Wide menu' : undefined} onClick={fold}>
          <Icon name={narrow ? 'unfold' : 'fold'} /><span className="word">{narrow ? 'Wide menu' : 'Narrow menu'}</span>
        </button>
        <div className="account">
          <span className="account-mark" aria-hidden="true">{user.username[0]}</span>
          <span className="account-name word"><strong>{user.username}</strong><span>{ROLES[user.role]}</span></span>
        </div>
        <button type="button" title={narrow ? 'Log out' : undefined} onClick={onLogOut}><Icon name="leave" /><span className="word">Log out</span></button>
      </div>
    </header>
  );
}
