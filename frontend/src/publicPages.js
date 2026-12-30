// The pages that anyone can open, in the order of the menu, and where old links lead now.

export const PUBLIC_PAGES = {
  home: { name: 'Home', title: 'Smarter ambulance response, simulated' },
  solution: { name: 'Solution', title: 'Solution' },
  results: { name: 'Results', title: 'Results' },
  hospitals: { name: 'For Hospitals', title: 'For hospitals' },
  about: { name: 'About', title: 'About' },
};

// Before, the home page and the about page were long and had these parts.
export const MOVED = {
  'home/problem': 'solution',
  'home/solution': 'solution',
  'home/corridor': 'solution',
  'home/action': 'results',
  'home/results': 'results',
  'home/faq': 'about/faq',
  'about/how': 'home/how',
  'about/join': 'hospitals',
};

/** The part after "#/", with old addresses replaced by the new ones. */
export function readPath() {
  const path = window.location.hash.replace(/^#\/?/, '');
  if (!Object.hasOwn(MOVED, path)) return path;
  window.history.replaceState(null, '', `#/${MOVED[path]}`); // so that "back" does not return to the old address
  return MOVED[path];
}
