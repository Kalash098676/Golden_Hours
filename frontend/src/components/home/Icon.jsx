const PATHS = {
  traffic: 'M5 16v2.5M19 16v2.5M4 16h16v-4l-2-5.5A1.5 1.5 0 0 0 16.6 5.500H7.400A1.5 1.5 0 0 0 6 6.500L4 12v4Zm0-4h16M7.5 14h.1M16.4 14h.1',
  signal: 'M8 3h8v18H8zM12 7.200v.1M12 12v.1M12 16.800v.1',
  pin: 'M12 21c-1-3-6-6.5-6-11a6 6 0 0 1 12 0c0 4.5-5 8-6 11Zm0-9.500v.1',
  screen: 'M3 5h18v11H3zM9 20h6M12 16v4',
  server: 'M4 4h16v6H4zM4 14h16v6H4zM7.5 7v.1M7.5 17v.1',
  data: 'M4 6.500C4 4.6 7.6 3 12 3s8 1.6 8 3.500S16.4 10 12 10 4 8.4 4 6.500Zm0 0v11C4 19.4 7.6 21 12 21s8-1.6 8-3.500v-11M4 12c0 1.9 3.6 3.5 8 3.500s8-1.6 8-3.5',
  live: 'M12 12v.1M8.5 15.500a5 5 0 0 1 0-7M15.5 8.500a5 5 0 0 1 0 7M5.6 18.400a9 9 0 0 1 0-12.800M18.4 5.600a9 9 0 0 1 0 12.8',
  map: 'm3 6 6-2.5 6 2.5 6-2.500v14.500L15 20.5 9 18l-6 2.500zM9 3.500V18M15 6v14.5',
  roads: 'M7 21 10 3M17 21 14 3M12 5v2M12 11v2M12 17v2',
  route: 'M6 18.500a2 2 0 1 0 0 .1M18 5.500a2 2 0 1 0 0 .1M8 18.500h6.500a3.25 3.25 0 0 0 0-6.500h-5a3.25 3.25 0 0 1 0-6.500H16',
  forest: 'M9 3 4 11h2.500L3 17h12l-3.5-6H14zM9 17v4M17 8l4 9h-3v4',
  play: 'M3 5h18v14H3zM10 9v6l5-3z',
  hospital: 'M4 21V6h16v15zM12 9v6M9 12h6M10 21v-3h4v3',
};

export default function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
