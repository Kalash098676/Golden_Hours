// The choices in the small forms that open after clicking the map.

import { SEVERITIES, TYPES } from './labels.js';

export const EMERGENCY_FIELDS = [
  { name: 'type', label: 'Type', options: Object.entries(TYPES) },
  { name: 'severity', label: 'Severity', options: Object.entries(SEVERITIES).map(([value, text]) => [Number(value), text]) },
];
export const CONGESTION_FIELDS = [
  { name: 'multiplier', label: 'Slowdown', options: [[3, '3x slower'], [2, '2x slower'], [6, '6x slower'], [10, '10x slower']] },
  { name: 'radiusMeters', label: 'Radius', options: [[150, '150 m'], [80, '80 m'], [300, '300 m']] },
  { name: 'durationMinutes', label: 'Lasts for', options: [[15, '15 minutes'], [5, '5 minutes'], [60, '1 hour']], wide: true },
];
