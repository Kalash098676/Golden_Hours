import { useEffect, useRef, useState } from 'react';
import Logo from '../Logo.jsx';
import { PHOTOS, SECTIONS } from './content.js';
import { useReveal, wantsLessMotion } from './hooks.js';
import '../../styles/home.css';

const scrollTo = (id) => document.getElementById(id)?.scrollIntoView({ behavior: wantsLessMotion() ? 'auto' : 'smooth' });

/** A link to a part of the home or about page. A second click does not change the address, so it scrolls itself. */
export const linkTo = (target, id, area = target) => ({
  href: `#/${target}/${id}`,
  onClick: () => { if (target === area) scrollTo(id); },
});

/**
 * The menu and the end of the public pages.
 * @param {'home' | 'about'} area  the page that is shown
 * @param {string} [section]  part of the page to show first
 */
export default function HomeFrame({ user, area, section, children }) {
  const page = useRef(null);
  const shown = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useReveal(page);

  useEffect(() => {
    if (section && shown.current) scrollTo(section);
    else if (section) document.getElementById(section)?.scrollIntoView();
    else window.scrollTo(0, 0);
    shown.current = true;
  }, [section]);

  const links = SECTIONS.map(([id, name]) => <a key={id} {...linkTo('home', id, area)}>{name}</a>);
  const about = <a href="#/about" aria-current={area === 'about' ? 'page' : undefined}>About</a>;
  const account = <a href={user ? '#/' : '#/login'}>{user ? 'Open the simulator' : 'Log in'}</a>;

  return (
    <div className="home" ref={page}>
      <header className="home-bar">
        <Logo />
        <button type="button" className="menu-button" aria-expanded={menuOpen} aria-controls="home-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? 'Close' : 'Menu'}</button>
        <nav id="home-menu" className={menuOpen ? 'home-menu open' : 'home-menu'} aria-label="Main" onClick={() => setMenuOpen(false)}>
          {links}
          {about}
          {account}
          <a className="cta" href="#/demo">Live simulation</a>
        </nav>
        <div className="scroll-road" aria-hidden="true"><i /><span><b className="mini-ambulance" /></span></div>
      </header>

      <main>{children}</main>

      <footer className="home-foot">
        <div className="foot-about">
          <Logo />
          <p>A simulation that tests where ambulances should wait and when lights should turn green. Built for Indiranagar, Bengaluru.</p>
          <p>In a real emergency in India, call 112 or 108.</p>
        </div>
        <nav aria-label="Home page sections"><h2>Home page</h2>{links}</nav>
        <nav aria-label="Project"><h2>Project</h2><a href="#/demo">Live simulation</a>{about}<a href="#/register">Register a hospital</a>{account}<a {...linkTo('about', 'technology', area)}>Technology</a><a {...linkTo('about', 'future', area)}>Future scope</a><a href="https://github.com/Kalash098676/Golden_Hours">Source code</a></nav>
        <div>
          <h2>Built with</h2>
          <p>React, Vite, Node.js, Express, MongoDB, WebSockets and Leaflet.</p>
          <p>Roads, signals and hospital names © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, ODbL.</p>
        </div>
        <p className="foot-end">
          Photos, cropped and resized:{' '}
          {PHOTOS.map(([name, link, author, licence, licenceLink], i) => <span key={name}>{i > 0 && '; '}<a href={link}>{name}</a> by {author}, <a href={licenceLink}>{licence}</a></span>)}.
          <br />© 2026 GoldenHour. A simulation, not an emergency service.
        </p>
      </footer>
    </div>
  );
}
