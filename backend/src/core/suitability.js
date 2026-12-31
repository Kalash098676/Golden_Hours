// What is on board of an ambulance. The program only shows and warns: which patient needs which ambulance is a medical
// rule, and no doctor has given us one. Pure, and no imports, because the pages use it too.

/** Basic or advanced life support. Null: nobody has entered it. */
export const LEVELS = ['BASIC', 'ADVANCED'];

/** Should a person look at this again? @returns {'BASIC' | 'UNKNOWN' | null} */
export function equipmentDoubt(severity, level) {
  if (severity !== 1 || level === 'ADVANCED') return null;
  return level === 'BASIC' ? 'BASIC' : 'UNKNOWN';
}
