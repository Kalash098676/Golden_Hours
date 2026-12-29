import placement from '../../data/placement.json';

/** The four cases of the placement experiment. Each keeps its colour everywhere on the page. */
export const CASES = [
  { key: 'current', name: 'Normal traffic', detail: 'Random waiting spots, normal signals', colour: '#8a97b5' },
  { key: 'corridorOnly', name: 'Green corridor only', detail: 'Random waiting spots, lights turn green', colour: '#1fa873' },
  { key: 'placementOnly', name: 'Smart positioning only', detail: 'Planned waiting spots, normal signals', colour: '#7c9cff' },
  { key: 'both', name: 'Combined approach', detail: 'Planned waiting spots and green lights', colour: '#38f2a5' },
].map((item) => ({
  ...item,
  average: placement.cases[item.key].total.mean,
  saved: placement.savedComparedWithCurrent[item.key]?.total.meanSaved ?? 0,
}));
