// When the place of an ambulance was unknown during a trip. The reports need it: a tracker that is silent at the
// patient's door makes an arrival look late.

import { isLost } from './duty.js';

/** Opens and closes the gaps of each call. Changes the calls of a world that is being made. */
export function noteSilences(world, onChange) {
  for (const call of world.emergencies) {
    const ambulance = world.ambulances.find(({ id }) => id === call.ambulanceId);
    if (!ambulance || ambulance.emergencyId !== call.id) continue;
    const silences = call.silences ?? [];
    const isOpen = silences.length > 0 && silences.at(-1).to === null;
    if (isLost(ambulance) === isOpen) continue;
    call.silences = isOpen ? silences.with(-1, { ...silences.at(-1), to: world.simTime }) : [...silences, { from: world.simTime, to: null }];
    onChange(call);
  }
}
