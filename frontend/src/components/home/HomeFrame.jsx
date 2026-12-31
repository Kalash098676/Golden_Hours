import { useEffect, useRef, useState } from 'react';
import { PUBLIC_PAGES } from '../../publicPages.js';
import Logo from '../Logo.jsx';
import ThemeButton from '../ThemeButton.jsx';
import { useReveal, wantsLessMotion } from './hooks.js';
import '../../styles/home.css';

const glide = () => ({ behavior: wantsLessMotion() ? 'auto' : 'smooth' });
const scrollTo = (id) => document.getElementById(id)?.scrollIntoView(glide());

/** A link to a part of the home page. A second click does not change the address, so it scrolls itself. */
export const linkToPart = (area, id) => ({ href: `#/home/${id}`, onClick: () => { if (area === 'home') scrollTo(id); } });

/**
 * The menu and the end of the public pages. The menu is short, and the end links to everything.
 * @param {string} area  the page that is shown, a key of PUBLIC_PAGES
 * @param {string} [section]  part of the page to show first, such as "how" in #/home/how
 */
export default function HomeFrame({ user, area, section, children }) {
  const page = useRef(null);
  const shown = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useReveal(page);

  useEffect(() => {
    const target = section && document.getElementById(section);
    if (target?.tagName === 'DETAILS') target.open = true;
    if (!target) window.scrollTo(0, 0);
    else if (shown.current) scrollTo(section);
    else target.scrollIntoView();
    shown.current = true;
  }, [section]);

  const linkTo = (key) => (
    <a key={key} href={`#/${key}`} aria-current={key === area ? 'page' : undefined} onClick={() => { if (key === area) window.scrollTo({ top: 0, ...glide() }); }}>{PUBLIC_PAGES[key].name}</a>
  );
  const [home, ...others] = Object.keys(PUBLIC_PAGES);
  const account = <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>;

  return (
    <div className="home" ref={page}>
      <header className="home-bar">
        <Logo />
        <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="home-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? 'Close' : 'Menu'}</button>
        <nav id="home-menu" className={menuOpen ? 'home-menu open' : 'home-menu'} aria-label="Main" onClick={() => setMenuOpen(false)}>
          {Object.keys(PUBLIC_PAGES).filter((key) => key !== 'solution').map(linkTo)}
          {account}
          <a className="cta" href="#/demo">Live simulation</a>
        </nav>
        <ThemeButton />
        <div className="scroll-road" aria-hidden="true"><i /><span>
          <svg viewBox="0 0 30 18"><path fill="#fff" d="M1 3a2 2 0 0 1 2-2h16v3h4.500L29 9v6H1z" /><path fill="#2f6fe0" d="M21 5.500h2L26.200 9H21z" /><path fill="#e5484d" d="M9 3.500h3V6h2.500v3H12v2.500H9V9H6.500V6H9zM15 0h3v1.500h-3z" /><g fill="#050b1a" stroke="#fff"><circle cx="8" cy="15" r="2.500" /><circle cx="23" cy="15" r="2.500" /></g></svg>
        </span></div>
      </header>

      <main>{children}</main>

      <footer className="home-foot">
        <div>
          <Logo />
          <p>A simulation, not an emergency service. In a real emergency in India, call 112 or 108.</p>
        </div>
        <nav aria-label="Pages">{linkTo(home)}<a {...linkToPart(area, 'how')}>How it works</a>{others.map(linkTo)}<a {...linkToPart(area, 'about')}>About</a><a href="#/demo">Live simulation</a><a href="#/register">Register a hospital</a>{account}<a href="https://github.com/Kalash098676/Golden_Hours">Source code</a></nav>
        <p className="foot-end">Roads, signals and hospital names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL. © 2026 GoldenHour.</p>
      </footer>
    </div>
  );
}

/** The first lines of every page except Home. */
export function PageHead({ title, children }) {
  return <section className="page-head"><h1>{title}</h1><p>{children}</p></section>;
}
