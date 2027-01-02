// The pages that anyone can open, in the order of the menu, and where old links lead now.

export const PUBLIC_PAGES = {
  home: { name: 'Home', title: 'Smarter ambulance response, simulated' },
  solution: { name: 'Solution', title: 'Solution' },
  results: { name: 'Results', title: 'Results' },
  guide: { name: 'Video guide', title: 'Video guide' },
  hospitals: { name: 'For Hospitals', title: 'For hospitals' },
};

// Before, parts of the home page were elsewhere, and "About" was a page of its own.
export const MOVED = {
  'home/problem': 'solution',
  'home/solution': 'solution',
  'home/corridor': 'solution',
  'home/action': 'results',
  'home/results': 'results',
  about: 'home/about',
  'about/faq': 'home/faq',
  'about/details': 'home/details',
  'about/differs': 'home/differs',
  'about/pilot': 'home/pilot',
  'about/features': 'home/features',
  'about/technology': 'home/about',
  'home/technology': 'home/about',
  'home/system': 'home/about',
  'home/severity': 'solution/severity',
  'about/uses': 'home/uses',
  'about/future': 'home/future',
  'about/how': 'home/how',
  'about/join': 'hospitals',
};

/** Pages of the app that need a login. App.jsx says who may open which one. */
export const APP_PATHS = ['live', 'race', 'analytics', 'manage', 'hospital', 'job'];

/** If an address exists. This does not say who may open it. */
export function isKnown(path) {
  const [area, code] = path.split('/');
  if (['phone', 'book', 'track'].includes(area)) return Boolean(code);
  return ['', 'login', 'demo', ...APP_PATHS].includes(path) || area === 'register' || Object.hasOwn(PUBLIC_PAGES, area);
}

/** The part after "#/", with old addresses replaced by the new ones. */
export function readPath() {
  const path = window.location.hash.replace(/^#\/?/, '');
  if (!Object.hasOwn(MOVED, path)) return path;
  window.history.replaceState(null, '', `#/${MOVED[path]}`); // so that "back" does not return to the old address
  return MOVED[path];
}
