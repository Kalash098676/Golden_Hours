// The words for each action in the activity log. The backend sends only names.

const TEXT = {
  login: () => 'Logged in',
  logout: () => 'Logged out',
  'login.wrongCode': () => 'Wrong code at login',
  'twoFactor.on': () => 'Turned on the second login step',
  'login.failed': () => 'Wrong password at login',
  'ambulance.add': (what) => `Added ambulance ${what}`,
  'ambulance.move': (what) => `Moved ambulance ${what}`,
  'ambulance.reposition': (what) => `Sent ${what} to another waiting spot`,
  'ambulance.retire': (what) => `Retired ambulance ${what}`,
  'ambulance.tracker': (what) => `Changed the tracker of ${what}`,
  'ambulance.phone': (what) => `Changed the phone number of ${what}`,
  'ambulance.level': (what) => `Changed the equipment of ${what}`,
  'ambulance.duty': (what) => `Changed the duty of ${what}`,
  'hospital.add': (what) => `Added hospital ${what}`,
  'hospital.update': (what) => `Changed ${what}`,
  'hospital.password': (what) => `Reset the password of ${what}`,
  'hospital.close': (what) => `Closed ${what}`,
  'registration.approve': (what) => `Approved ${what}`,
  'booking.link': (what) => `Made a new booking link${what ? ` for ${what}` : ''}`,
  'area.retry': (what) => `Started the map of ${what} again`,
  'area.upload': (what) => `Built the map of ${what} with a browser`,
  'registration.reject': (what) => `Rejected ${what}`,
  'signal.priority': (what) => `Asked a simulated signal for priority: ${what}`,
  'signal.withdraw': (what) => `Cancelled a simulated signal request: ${what}`,
  'signal.timings': (what) => `Changed the signal times at ${what}`,
  'simulation.update': () => 'Changed the simulation',
  'congestion.add': () => 'Added a traffic jam',
  'congestion.remove': () => 'Removed a traffic jam',
  'emergency.create': () => 'Created an emergency',
  'emergency.place': () => 'Corrected the place of a patient',
  'emergency.assign': () => 'Changed the ambulance of a call',
  'emergency.accepted': () => 'Entered that a crew accepted its call',
  'emergency.reason': () => 'Gave the reason for a different decision',
  'emergency.missed': () => 'Noted a call that was not entered',
  'patient.view': () => 'Looked at the exact place of a patient',
  'patient.erase': () => 'Deleted the exact place of a patient',
  'emergency.hospital': () => 'Chose another hospital for a patient',
  'emergency.route': () => 'Chose another route for an ambulance',
  'emergency.cancel': () => 'Cancelled an emergency',
  'emergency.close': () => 'Closed a trip by hand',
  'phone.invite': () => 'Made a link for a phone',
  'phone.stopAll': () => 'Stopped all phones',
  'beds.report': () => 'Reported its free beds',
  'patient.answer': () => 'Accepted or refused a patient',
  'plan.choose': () => 'Chose a demo plan',
  'dispatcher.add': (what) => `Added login ${what}`,
  'dispatcher.update': (what) => `Changed login ${what}`,
  'dispatcher.password': (what) => `Reset the password of ${what}`,
  'dispatcher.twoFactor': (what) => `Reset the second login step of ${what}`,
  'driver.add': (what) => `Added driver ${what}`,
  'driver.update': (what) => `Changed driver ${what}`,
  'driver.password': (what) => `Reset the password of driver ${what}`,
};

/** A new action that has no words here yet is shown by its name. */
export const auditText = ({ action, target }) => TEXT[action]?.(target ?? '').trim() ?? action;

/** { totalBeds: 5 } becomes "total beds: 5". */
export function auditDetails(details) {
  return Object.entries(details ?? {})
    .map(([name, value]) => `${name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}: ${
      Array.isArray(value) ? value.join(', ') : { true: 'yes', false: 'no' }[value] ?? value
    }`)
    .join(' · ');
}
