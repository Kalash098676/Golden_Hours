// The texts of the public pages. Numbers never stand here: they come from the saved experiments.

/** What signals do for each severity, as in backend/src/core/signals/policy.js. */
export const SIGNAL_HELP = {
  1: 'Lights turn green early.',
  2: 'A green light stays on longer.',
  3: 'Lights keep their usual cycle.',
};

/** Why ambulances come late, on the home page. */
export const REASONS = [
  ['pin', 'The starting place decides', 'An ambulance that waits on the wrong side of the area has lost minutes before it meets the first car.'],
  ['live', 'Waiting at the base is passive', 'If ambulances only react to calls, the closest one can be far away exactly when an area gets busy.'],
  ['traffic', 'Traffic slows even a siren', 'Full roads and red lights hold an ambulance up, and the delay changes with every hour.'],
  ['chart', 'Planning ahead closes gaps', 'Calls follow patterns by place and time. Waiting where the next call is likely shortens the drive.'],
];

/** The four steps on the home page. */
export const STEPS = [
  ['city', 'Expect the next call', 'Calls follow patterns. The system estimates where help is likely to be needed at this time of day.'],
  ['identify', 'Wait in the right place', 'Free ambulances wait close to those places, instead of all at one base.'],
  ['choose', 'Send the closest one', 'The ambulance that can arrive first is sent, and its route avoids traffic jams.'],
  ['corridor', 'Clear the way', 'Simulated traffic lights turn green early when a patient is critical.'],
];

/** What GoldenHour decides. The third one also shows SIGNAL_HELP. */
export const IDEAS = [
  ['pin', 'Where to wait', 'Six ambulances can cover an area well or badly. A planner compares possible waiting places and picks the ones with the shortest expected drive.'],
  ['route', 'Which way to drive', 'The shortest road is not always the fastest. Routes use the expected traffic at that hour, and change when a jam appears.'],
  ['signal', 'Who goes first', 'If patients have to wait, the most urgent one gets the next ambulance. Traffic lights help in the same order:'],
];

/** What each person gets. Everything here is a part of the app, or a measured result of the simulation. */
export const ROLES = [
  ['people', 'Patients', 'In the simulation, the average patient is reached sooner. Some wait longer, and the results show that too.'],
  ['screen', 'Dispatchers', 'All calls, ambulances and arrival times on one map, with a recommended ambulance and routes to compare.'],
  ['job', 'Ambulance drivers', 'Only their own job on a phone, with route and signals, in English, Hindi or Kannada.'],
  ['hospital', 'Hospitals', 'Who is on the way, how urgent it is and when they arrive.'],
];

/** The same three groups as in the README. */
export const STAGES = [
  ['Works today', 'badge-green', ['Choosing waiting places, sending ambulances and changing routes', 'Live map, and pages for admins, dispatchers, hospitals and drivers', 'A phone that moves an ambulance on the map by GPS', 'Reports, activity log, accounts and permissions']],
  ['Simulated', 'badge-blue', ['Patients, and ambulances without a phone', 'Traffic, and the predictions learned from it', 'The traffic lights', 'Hospital beds and specialties']],
  ['Planned, needs partners', 'badge-amber', ['Live positions of real ambulances', 'Real call records and traffic data', 'Signal controllers of the city, with its approval', 'A connection to hospital systems']],
];

/** The zigzag on the solution page. */
export const JOURNEY = [
  { scene: 'hospital', title: 'A hospital registers', text: 'It adds its beds and ambulances. An administrator checks the request.' },
  { scene: 'identify', title: 'A driver goes on duty', text: 'On a phone: confirm the ambulance, set the location, start.' },
  { scene: 'emergency', title: 'An emergency arrives', text: 'With a place, a type and a first guess of how urgent it is.' },
  { scene: 'choose', title: 'The best ambulance is sent', text: 'The free one that can arrive first by road.' },
  { scene: 'condition', title: 'The crew sets the condition', text: 'One tap at the patient. Critical needs a reason.' },
  { scene: 'corridor', title: 'Signals react', text: 'How much they help depends on the patient.', branch: true },
  { scene: 'incoming', title: 'The hospital sees the patient coming', text: 'With type, severity and arrival time.' },
  { scene: 'drive', title: 'The patient arrives', text: 'The ambulance is free for the next call.' },
];

/** The four cards on the home page. */
export const NEXT_PAGES = [
  ['guide', 'play', 'Video guide', 'Watch where to click and what happens, for visitors, dispatchers, hospitals and drivers.'],
  ['solution', 'pin', 'Solution', 'Better waiting spots and green lights, and the whole way of one patient, step by step.'],
  ['results', 'data', 'Results', 'The same patients, handled in four ways. Also what got worse, and what we assumed.'],
  ['hospitals', 'hospital', 'For Hospitals', 'See patients before they arrive, and manage your own ambulances and drivers.'],
];

/** What a hospital gets. Each point is a part of the hospital page of the app. */
export const HOSPITAL_POINTS = [
  ['live', 'Patients on their way', 'Type, severity and arrival time appear as soon as an ambulance is sent to you.'],
  ['traffic', 'Your ambulances', 'Which ones are on duty, free or on a trip. You can add more within your plan.'],
  ['screen', 'Your drivers', 'Each one gets an own login. You can reset a password or disable a driver at once.'],
  ['data', 'Severity log', 'Who confirmed or changed how urgent a patient is, when, and why.'],
];

export const PROBLEMS = [
  {
    photo: 'traffic', icon: 'traffic', tone: 'amber', title: 'Traffic congestion',
    text: 'When every lane is full, nobody can make room. Even with its siren on, an ambulance moves only as fast as the cars in front.',
    alt: 'Hundreds of cars, buses and motorbikes fill a wide road in Bengaluru at peak hour',
  },
  {
    photo: 'signal', icon: 'signal', tone: 'red', title: 'Red traffic signals',
    text: 'A signal does not know that an ambulance is coming. The crew has to stop, or cross on red very carefully.',
    alt: 'A traffic signal shows red at a road junction in Kerala',
  },
  {
    photo: 'ambulance', icon: 'pin', tone: 'blue', title: 'Waiting in the wrong place',
    text: 'A free ambulance may be parked on the other side of the area. Then minutes are lost before it meets the first red light.',
    alt: 'An ambulance is parked under trees beside a street in Bengaluru',
  },
];

export const FEATURES = [
  ['coverage', 1180, 720, 'Coverage map', 'Colours every road by the drive from the closest free ambulance, and shows better waiting spots.', 'Coverage map: roads coloured by the drive from the closest ambulance, with six planned waiting spots'],
  ['driver', 390, 780, 'Driver page', 'Only the driver’s own job and route, in English, Hindi or Kannada.', 'Driver page in Kannada on a phone, with the current job, the help from signals and the condition of the patient'],
  ['signals', 808, 677, 'Two ambulances, one junction', 'The more urgent patient goes first, and the reason is shown on the map.', 'Two ambulances approach the same junction, and the caption explains which one goes first'],
  ['race', 1389, 644, 'Race the same trip twice', 'Normal signals on one side and a green corridor on the other. Everything else is equal.', 'Two maps side by side: with normal signals the ambulance has waited at red, with the green corridor it has not'],
];

export const USES = [
  ['emergency', 'Emergency-response planning', 'Try out a busy evening or a road closure before it happens.', 'Add calls and traffic jams to the simulation and watch the effect.'],
  ['station', 'Ambulance station placement', 'Compare possible parking places before a city pays for them.', 'Waiting spots are planned for each part of the day and any number of ambulances.'],
  ['traffic', 'Urban traffic management', 'See what green lights for ambulances cost all other drivers.', 'Measured in a separate experiment with assumed traffic.'],
  ['hospital', 'Hospital access', 'Find streets from which a hospital is too far away.', 'Not built yet. The map shows the drive from ambulances, not to hospitals.'],
  ['city', 'Smart-city planning', 'Test ideas on a digital copy of the streets first.', 'Works for one area: Indiranagar, Bengaluru.'],
];

export const FUTURE = [
  ['live', 'Real ambulance GPS', 'Follow real vehicles and, at first, only make suggestions.'],
  ['traffic', 'Live traffic data', 'Replace our assumptions with counts from real roads.'],
  ['hospital', 'Hospital connection', 'Know which beds and specialists are free right now.'],
  ['forest', 'Predictions from real calls', 'Ours learned from simulated calls. Real records would show where help is needed most.'],
  ['signal', 'Real signal systems', 'Send requests through the city, with police in control.'],
  ['roads', 'More cities', 'Load the streets of another area and plan again.'],
];

export const COMPARISON = [
  ['Turns signals green for an ambulance', 'Yes, on real junctions', 'Only in simulation'],
  ['Shows where free ambulances should wait', 'Not described in the case study below', 'Yes, for each part of the day and day type'],
  ['Compares settings before anyone uses them', 'Not described for ambulances in the case study', 'Yes, with the same patients every time'],
  ['Reports what other drivers lose', 'Not described in the case study below', 'Yes, with assumed traffic'],
];

export const PILOT = [
  ['Watch first', 'Read a live GPS feed and only make suggestions. Compare them with what really happened.'],
  ['Use real data', 'Past calls, vehicle counts, real signal timings, and spots where ambulances may legally park.'],
  ['Connect through the city', 'Send requests to the existing signal controllers, which keep their own safety rules.'],
  ['Fail safely', 'If a GPS position is old or jumps, the request ends and the signal returns to normal.'],
  ['Police decide', 'Traffic police can cancel any request by hand, and every request is logged.'],
];

/** What a visitor, a hospital or a driver wants to know. How the methods work stands in the README. */
export const FAQ = [
  ['I need an ambulance now. Can I call one here?', 'No. Call 112 or 108. GoldenHour is a simulation and cannot send help to anyone.'],
  ['Are the ambulances on the map real?', 'No. The streets are real, but the patients, traffic, signals and nearly all ambulances are simulated. The only exception is a phone whose owner agreed to move an ambulance on the map by GPS.'],
  ['What can I try without an account?', 'The live simulation, the comparison with your own emergency on this page, and the video guide. You need no login and enter no personal details.'],
  ['Would help really arrive sooner?', 'In the simulation the average patient is reached sooner, mostly because ambulances wait in better places. That is no proof for real roads. It would first have to be tested with real calls and traffic data.'],
  ['Does anyone have to wait longer?', 'Yes. When an ambulance moves closer to one area, it moves away from another, so some patients wait longer. Other drivers also wait a little when lights turn green for an ambulance. The Results page shows both.'],
  ['How can my hospital take part?', 'Choose “Register a hospital” and enter your beds, specialties and up to five ambulances. An administrator checks the request. Save the private link you get, because it is the only way to see the answer. For now, hospitals and ambulances have to be in Indiranagar, Bengaluru.'],
  ['Does it cost anything?', 'No. The plans for hospitals only show how plans could work. Nothing is sold, and no payment details are asked for.'],
  ['I drive an ambulance. How do I get a login?', 'Your hospital creates it and gives you the username and password. You need only a phone with a browser. The driver page works in English, Hindi and Kannada.'],
  ['Does GoldenHour track my phone?', 'Only if you agree, and only while the page is open. Dispatchers then see where the ambulance is. Only the newest place is kept, and it is never saved. You can also use the driver page without GPS.'],
  ['I forgot my password. What now?', 'Drivers ask their hospital. Hospitals and dispatchers ask the administrator. You get a new password, and your old logins end.'],
  ['Can I use it in my city?', 'Not yet. It works only for Indiranagar, Bengaluru. Another area would need its own streets, new waiting places and the agreement of the local authorities.'],
];

export const PHOTOS = [
  ['Trafic In Bangalore', 'https://commons.wikimedia.org/wiki/File:Trafic_In_Bangalore.jpg', 'Diptiprakashpalai', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  ['Vengalloor Junction', 'https://commons.wikimedia.org/wiki/File:Vengalloor_Junction,_Thodupuzha_DSC02638_05.jpg', 'Ranjithsiji', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
  ['Ambulance (2026) 04', 'https://commons.wikimedia.org/wiki/File:Ambulance_(2026)_04.jpg', 'Gpkp', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
];
