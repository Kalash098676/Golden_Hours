import { describeAmbulance } from '../labels.js';

/** Green: can take a call. Blue: at work. Amber: needs attention. Grey: not on duty. Always with words. */
export default function AmbulanceBadge({ ambulance }) {
  const { status, free, location, atRed } = ambulance;
  let tone = '';
  if (location === 'LOST' || atRed) tone = 'badge-amber';
  else if (status !== 'AVAILABLE') tone = 'badge-blue';
  else if (free) tone = 'badge-green';
  return <span className={`badge ${tone}`}>{describeAmbulance(ambulance)}</span>;
}
