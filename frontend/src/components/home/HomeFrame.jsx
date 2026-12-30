import { useEffect, useRef, useState } from 'react';
import { PUBLIC_PAGES } from '../../publicPages.js';
import Logo from '../Logo.jsx';
import { useReveal, wantsLessMotion } from './hooks.js';
import '../../styles/home.css';

const glide = () => ({ behavior: wantsLessMotion() ? 'auto' : 'smooth' });
const scrollTo = (id) => document.getElementById(id)?.scrollIntoView(glide());

/** A link to a part of the home page. A second click does not change the address, so it scrolls itself. */
export const linkToPart = (area, id) => ({ href: `#/home/${id}`, onClick: () => { if (area === 'home') scrollTo(id); } });

/**
 * The menu and the end of the public pages.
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

  const [homeLink, ...pageLinks] = Object.entries(PUBLIC_PAGES).map(([key, { name }]) => (
    <a key={key} href={`#/${key}`} aria-current={key === area ? 'page' : undefined} onClick={() => { if (key === area) window.scrollTo({ top: 0, ...glide() }); }}>{name}</a>
  ));
  const links = <>{homeLink}<a {...linkToPart(area, 'how')}>How it works</a>{pageLinks}</>;
  const account = <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>;

  return (
    <div className="home" ref={page}>
      <header className="home-bar">
        <Logo />
        <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="home-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? 'Close' : 'Menu'}</button>
        <nav id="home-menu" className={menuOpen ? 'home-menu open' : 'home-menu'} aria-label="Main" onClick={() => setMenuOpen(false)}>
          {links}
          {account}
          <a className="cta" href="#/demo">Live simulation</a>
        </nav>
        <div className="scroll-road" aria-hidden="true"><i /><span><b className="mini-ambulance" /></span></div>
      </header>

      <main>{children}</main>

      <footer className="home-foot">
        <div>
          <Logo />
          <p>A simulation, not an emergency service. In a real emergency in India, call 112 or 108.</p>
        </div>
        <nav aria-label="Pages">{links}<a {...linkToPart(area, 'about')}>About</a><a href="#/demo">Live simulation</a><a href="#/register">Register a hospital</a>{account}<a href="https://github.com/Kalash098676/Golden_Hours">Source code</a></nav>
        <p className="foot-end">Roads, signals and hospital names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL. © 2026 GoldenHour.</p>
      </footer>
    </div>
  );
}

/** The first lines of every page except Home. */
export function PageHead({ title, children }) {
  return <section className="page-head"><h1>{title}</h1><p>{children}</p></section>;
}
