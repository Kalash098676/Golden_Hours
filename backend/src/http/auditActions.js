// The names of all changes in the activity log. No imports here, because the
// frontend's tests read this list too, without the backend's packages.

/** Every request that changes something. null: it changes nothing that lasts. */
export const ACTIONS = [
  ['POST', '/ambulances', 'ambulance.add'],
  ['PATCH', '/ambulances/:id', 'ambulance.move'],
  ['POST', '/ambulances/:id/reposition', 'ambulance.reposition'],
  ['DELETE', '/ambulances/:id', 'ambulance.retire'],
  ['POST', '/ambulances/:id/tracker', 'ambulance.tracker'],
  ['POST', '/ambulances/:id/phone', 'ambulance.phone'],
  ['POST', '/ambulances/:id/level', 'ambulance.level'],
  ['POST', '/ambulances/:id/duty', 'ambulance.duty'],
  ['POST', '/hospitals', 'hospital.add'],
  ['PATCH', '/hospitals/:id', 'hospital.update'],
  ['POST', '/hospitals/:id/booking', 'booking.link'],
  ['POST', '/hospitals/:id/password', 'hospital.password'],
  ['DELETE', '/hospitals/:id', 'hospital.close'],
  ['POST', '/registrations/:id/approve', 'registration.approve'],
  ['POST', '/registrations/:id/reject', 'registration.reject'],
  ['POST', '/areas/:id/retry', 'area.retry'],
  ['POST', '/areas/:id/roads', null],
  ['POST', '/areas/:id/roads/:id', 'area.upload'],
  ['DELETE', '/areas/:id/roads/:id', null],
  ['POST', '/users', 'dispatcher.add'],
  ['PATCH', '/users/:id', 'dispatcher.update'],
  ['POST', '/users/:id/password', 'dispatcher.password'],
  ['DELETE', '/users/:id/two-factor', 'dispatcher.twoFactor'],
  ['PATCH', '/signals/:id', 'signal.timings'],
  ['POST', '/signal-priority', 'signal.priority'],
  ['POST', '/signal-priority/:id/cancel', 'signal.withdraw'],
  ['PATCH', '/simulation', 'simulation.update'],
  ['POST', '/traffic/congestion', 'congestion.add'],
  ['DELETE', '/traffic/congestion/:id', 'congestion.remove'],
  ['POST', '/emergencies', 'emergency.create'],
  ['POST', '/emergencies/:id/assign', 'emergency.assign'],
  ['POST', '/emergencies/:id/accepted', 'emergency.accepted'],
  ['POST', '/emergencies/missed', 'emergency.missed'],
  ['POST', '/emergencies/:id/reason', 'emergency.reason'],
  ['POST', '/emergencies/:id/hospital', 'emergency.hospital'],
  ['POST', '/emergencies/:id/route', 'emergency.route'],
  ['POST', '/emergencies/:id/place', 'emergency.place'],
  ['POST', '/emergencies/:id/cancel', 'emergency.cancel'],
  ['POST', '/emergencies/:id/close', 'emergency.close'],
  ['DELETE', '/emergencies/:id/patient', 'patient.erase'],
  ['POST', '/phones', 'phone.invite'],
  ['DELETE', '/phones', 'phone.stopAll'],
  ['POST', '/hospital/beds', 'beds.report'],
  ['POST', '/hospital/patients/:id/answer', 'patient.answer'],
  ['POST', '/hospital/booking', 'booking.link'],
  ['POST', '/hospital/plan', 'plan.choose'],
  ['POST', '/hospital/ambulances', 'ambulance.add'],
  ['POST', '/hospital/drivers', 'driver.add'],
  ['PATCH', '/hospital/drivers/:id', 'driver.update'],
  ['POST', '/hospital/drivers/:id/password', 'driver.password'],
  ['POST', '/routes/compare', null],
  ['POST', '/races', null],
];

/** The action of a request, null if it needs no entry, undefined if nobody has decided that yet. */
export function actionOf(method, path) {
  const parts = path.split('/');
  return ACTIONS.find(([itsMethod, pattern]) => {
    const wanted = pattern.split('/');
    return itsMethod === method && wanted.length === parts.length && wanted.every((part, i) => part === ':id' || part === parts[i]);
  })?.[2];
}
