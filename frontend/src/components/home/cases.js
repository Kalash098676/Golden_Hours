import placement from '../../data/placement.json';

/** The four cases of the placement experiment. Each keeps its colour everywhere on the page. */
export const CASES = [
  { key: 'current', name: 'Normal traffic', detail: 'Random waiting spots, normal signals', colour: '#6b7f9e' },
  { key: 'corridorOnly', name: 'Green corridor only', detail: 'Random waiting spots, lights turn green', colour: '#19b982' },
  { key: 'placementOnly', name: 'Smart positioning only', detail: 'Planned waiting spots, normal signals', colour: '#ffb547' },
  { key: 'both', name: 'Combined approach', detail: 'Planned waiting spots and green lights', colour: '#1479f8' },
].map((item) => ({
  ...item,
  average: placement.cases[item.key].total.mean,
  saved: placement.savedComparedWithCurrent[item.key]?.total.meanSaved ?? 0,
}));
